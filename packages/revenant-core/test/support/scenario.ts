// Partition scenarios for the Merge Ritual property tests (design Correctness Properties, terms;
// Properties 13 and 14). A partition scenario starts In_Sync and runs one or more partition
// windows. Each window may start with In_Sync Mutations, then severs one or both Peers, applies
// Mutations by either Peer, restores the severed Peers (with optional Mutations between two
// restores and after them), triggers the Merge Ritual, applies optional Mutations during the
// ritual, and releases the ritual's wait so that it completes.
//
// Edits mostly target the same few entities, and some come as pairs (one edit by each Peer of the
// same entity, back to back), so concurrent edits of one field are frequent. One pair in three
// writes the same patch twice, so concurrent edits with equal values are frequent too.
//
// runScenario runs a scenario on a harness and records every call with what the engine returned:
// for each Mutation its resolved value, the acting Peer's Logical_Clock after the call (the
// Mutation's stamp), the Time_Source values it read, and whether the engine queued it; for each
// completed ritual its summary and the Time_Source values it read. oracle.ts computes the expected
// merge results from such a recording alone.

import fc from 'fast-check';

import type {
  CheckpointPatch,
  DevicePeerId,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  LedgerMetaPatch,
  MergeRitualSummary,
  PatrolCheckpoint,
} from '../../src/index';
import type {
  AppendLedgerEntryCommand,
  EditLedgerMetaCommand,
  MutationCommand,
  ReleaseRitualCommand,
  RestoreSignalCommand,
  SeverSignalCommand,
  TriggerMergeRitualCommand,
  UpdateCheckpointCommand,
} from './arbitraries';
import {
  appendLedgerEntryCommandArb,
  checkpointPatchArb,
  describeCommand,
  editLedgerMetaCommandArb,
  ledgerMetaPatchArb,
  peerArb,
  updateCheckpointCommandArb,
} from './arbitraries';
import type { CallOutcome, Harness, StepRecord } from './harness';
import { createHarness, isInSync } from './harness';

// ---------------------------------------------------------------------------
// Scenarios
// ---------------------------------------------------------------------------

/** One partition window and the In_Sync work before it. Every Mutation is well-formed. */
export interface PartitionWindow {
  /** Mutations before the window, while the Peers are In_Sync: each is delivered live. */
  readonly inSync: readonly MutationCommand[];
  /** The Peers severed at the start of the window, in sever order: one Peer or both. */
  readonly severed: readonly DevicePeerId[];
  /** Mutations while every severed Peer is undead. */
  readonly offline: readonly MutationCommand[];
  /** The severed Peers in restore order. */
  readonly restored: readonly DevicePeerId[];
  /** Mutations after the first of two restores and before the second; empty when one Peer was severed. */
  readonly betweenRestores: readonly MutationCommand[];
  /**
   * Mutations after every restore and before the trigger. They are Pending_Ops when anything is
   * pending (DD-9); when the window has queued nothing yet, the Peers are In_Sync again and they
   * are delivered live.
   */
  readonly beforeTrigger: readonly MutationCommand[];
  /** Mutations while the Merge Ritual is in progress; the same ritual delivers them. */
  readonly duringRitual: readonly MutationCommand[];
}

export interface PartitionScenario {
  /** At least one window. Each window ends with a completed Merge Ritual. */
  readonly windows: readonly PartitionWindow[];
}

/** Where a scenario is when a step's call is made. */
export type ScenarioPhase =
  /** Both Peers alive and nothing pending: before a window, or before its first sever. */
  | 'in-sync'
  /** Every severed Peer undead (also the second sever and the first restore). */
  | 'severed'
  /** One of two severed Peers restored (also the second restore). */
  | 'between-restores'
  /** Both Peers alive again, before the trigger (also the trigger). */
  | 'restored'
  /** The Merge Ritual in progress (also the release that completes it). */
  | 'ritual';

/** Every command a scenario runs. All are well-formed, and the scenario's order makes each one valid. */
export type ScenarioCommand =
  | SeverSignalCommand
  | RestoreSignalCommand
  | MutationCommand
  | TriggerMergeRitualCommand
  | ReleaseRitualCommand;

/** One step of a scenario, before it runs. */
export interface PlannedStep {
  /** 0-based position of the step's window. */
  readonly window: number;
  readonly phase: ScenarioPhase;
  readonly command: ScenarioCommand;
}

/** Most windows in a generated scenario by default. */
export const DEFAULT_MAX_WINDOWS = 3;

export interface PartitionScenarioOptions {
  /** Most windows per scenario; a whole number, 1 or more. Default DEFAULT_MAX_WINDOWS (3). */
  readonly maxWindows?: number;
}

const TRIGGER_MERGE_RITUAL: TriggerMergeRitualCommand = Object.freeze({ kind: 'triggerMergeRitual' });
const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });

/**
 * Indexes of paired edits: below 9, so both Replicas pick the same entity. The nine seed entries
 * hold positions 0 to 8 of every ledger pick list, and the six posts are the same in both Replicas.
 * Mostly 0 to 2, so pairs and single edits often meet on one entity.
 */
const pairIndexArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.nat({ max: 2 }) },
  { weight: 1, arbitrary: fc.nat({ max: 8 }) },
);

/** Two patches for a pair of edits: one time in three the same patch twice, so the values are equal. */
function patchPairArb<P>(patchArb: fc.Arbitrary<P>): fc.Arbitrary<readonly [P, P]> {
  return fc.oneof(
    { weight: 1, arbitrary: patchArb.map((patch): readonly [P, P] => [patch, patch]) },
    { weight: 2, arbitrary: fc.tuple(patchArb, patchArb) },
  );
}

/** One edit by each Peer of the same entity, back to back, either Peer first. */
const editPairArb: fc.Arbitrary<readonly MutationCommand[]> = fc.oneof(
  fc
    .tuple(peerArb, pairIndexArb, patchPairArb<LedgerMetaPatch>(ledgerMetaPatchArb))
    .map(([first, index, [firstPatch, secondPatch]]): readonly MutationCommand[] =>
      Object.freeze([ledgerEdit(first, index, firstPatch), ledgerEdit(otherPeerOf(first), index, secondPatch)]),
    ),
  fc
    .tuple(peerArb, pairIndexArb, patchPairArb<CheckpointPatch>(checkpointPatchArb))
    .map(([first, index, [firstPatch, secondPatch]]): readonly MutationCommand[] =>
      Object.freeze([
        checkpointUpdate(first, index, firstPatch),
        checkpointUpdate(otherPeerOf(first), index, secondPatch),
      ]),
    ),
);

/** One item of a phase: a single Mutation by either Peer (from arbitraries.ts), or a pair of edits. */
const mutationItemArb: fc.Arbitrary<readonly MutationCommand[]> = fc.oneof(
  { weight: 2, arbitrary: editLedgerMetaCommandArb.map(single) },
  { weight: 2, arbitrary: updateCheckpointCommandArb.map(single) },
  { weight: 1, arbitrary: appendLedgerEntryCommandArb.map(single) },
  { weight: 3, arbitrary: editPairArb },
);

/** The Mutations of one phase: up to `maxItems` items, flattened. */
function mutationsArb(maxItems: number): fc.Arbitrary<readonly MutationCommand[]> {
  return fc
    .array(mutationItemArb, { maxLength: maxItems, size: 'max' })
    .map((items): readonly MutationCommand[] => Object.freeze(items.flat()));
}

/** Sever plans: device-a alone, device-b alone, or both in either order. Half the windows sever one Peer. */
const severedArb: fc.Arbitrary<readonly DevicePeerId[]> = fc.constantFrom<readonly DevicePeerId[]>(
  Object.freeze(['device-a']),
  Object.freeze(['device-b']),
  Object.freeze(['device-a', 'device-b']),
  Object.freeze(['device-b', 'device-a']),
);

const windowArb: fc.Arbitrary<PartitionWindow> = fc
  .record({
    inSync: mutationsArb(3),
    severed: severedArb,
    restoreInReverse: fc.boolean(),
    offline: mutationsArb(5),
    betweenRestores: mutationsArb(2),
    beforeTrigger: mutationsArb(2),
    duringRitual: mutationsArb(2),
  })
  .map(
    ({ inSync, severed, restoreInReverse, offline, betweenRestores, beforeTrigger, duringRitual }): PartitionWindow =>
      Object.freeze({
        inSync,
        severed,
        offline,
        restored: Object.freeze(restoreInReverse ? [...severed].reverse() : [...severed]),
        betweenRestores: severed.length === 2 ? betweenRestores : Object.freeze([]),
        beforeTrigger,
        duringRitual,
      }),
  );

/**
 * Partition scenarios of 1 to `maxWindows` windows. Each scenario prints as its command list, so
 * fast-check counterexamples read as calls.
 */
export function partitionScenarioArb(options: PartitionScenarioOptions = {}): fc.Arbitrary<PartitionScenario> {
  const maxWindows = options.maxWindows ?? DEFAULT_MAX_WINDOWS;
  if (!Number.isSafeInteger(maxWindows) || maxWindows < 1) {
    throw new RangeError(`partitionScenarioArb: maxWindows must be a whole number, 1 or more; received ${maxWindows}.`);
  }
  return fc
    .array(windowArb, { minLength: 1, maxLength: maxWindows, size: 'max' })
    .map((windows) => describedScenario({ windows: Object.freeze(windows) }));
}

/** The scenario's steps in run order. */
export function scenarioSteps(scenario: PartitionScenario): readonly PlannedStep[] {
  const steps: PlannedStep[] = [];
  scenario.windows.forEach((plan, window) => {
    const add = (phase: ScenarioPhase, command: ScenarioCommand): void => {
      steps.push(Object.freeze({ window, phase, command }));
    };
    for (const mutation of plan.inSync) add('in-sync', mutation);
    plan.severed.forEach((peer, position) => add(position === 0 ? 'in-sync' : 'severed', severCommand(peer)));
    for (const mutation of plan.offline) add('severed', mutation);
    plan.restored.forEach((peer, position) => {
      if (position === 0) {
        add('severed', restoreCommand(peer));
        return;
      }
      for (const mutation of plan.betweenRestores) add('between-restores', mutation);
      add('between-restores', restoreCommand(peer));
    });
    for (const mutation of plan.beforeTrigger) add('restored', mutation);
    add('restored', TRIGGER_MERGE_RITUAL);
    for (const mutation of plan.duringRitual) add('ritual', mutation);
    add('ritual', RELEASE_RITUAL);
  });
  return Object.freeze(steps);
}

/** The scenario as call-like text, one line per window. */
export function describeScenario(scenario: PartitionScenario): string {
  const lines = scenario.windows.map(() => [] as string[]);
  for (const step of scenarioSteps(scenario)) lines[step.window]?.push(describeCommand(step.command));
  return lines.map((calls, window) => `window ${window + 1}: ${calls.join('; ')}`).join('\n');
}

// ---------------------------------------------------------------------------
// Recordings
// ---------------------------------------------------------------------------

/** How the engine routed an accepted Mutation: 'live' to both Replicas, or 'queued' as a Pending_Op. */
export type Delivery = 'live' | 'queued';

interface RecordedStepBase {
  /** 0-based position of the step's window. */
  readonly window: number;
  readonly phase: ScenarioPhase;
  /** The harness's record of the step: snapshots before and after, Time_Source values, notifications. */
  readonly step: StepRecord;
}

export interface RecordedSignalChange extends RecordedStepBase {
  readonly kind: 'severSignal' | 'restoreSignal';
  readonly command: SeverSignalCommand | RestoreSignalCommand;
  readonly peer: DevicePeerId;
}

interface RecordedMutationBase extends RecordedStepBase {
  readonly peer: DevicePeerId;
  /** The acting Peer's Logical_Clock after the call, from the engine's snapshot: the Mutation's stamp. */
  readonly clock: number;
  /** Time_Source values the engine read during the call (the design allows one for appends and checkpoint updates, none for ledger edits). */
  readonly timeValues: readonly EpochMillis[];
  /** As observed: 'queued' when the call raised the acting Peer's Pending_Op count, otherwise 'live'. */
  readonly delivery: Delivery;
}

export interface RecordedAppend extends RecordedMutationBase {
  readonly kind: 'appendLedgerEntry';
  readonly command: AppendLedgerEntryCommand;
  /** The created entry the call resolved with. */
  readonly result: LedgerEntry;
}

export interface RecordedLedgerEdit extends RecordedMutationBase {
  readonly kind: 'editLedgerMeta';
  readonly command: EditLedgerMetaCommand;
  /** The entry id the index target picked in the acting Replica. */
  readonly entryId: string;
  /** The edited entry the call resolved with. */
  readonly result: LedgerEntry;
}

export interface RecordedCheckpointUpdate extends RecordedMutationBase {
  readonly kind: 'updateCheckpoint';
  readonly command: UpdateCheckpointCommand;
  /** The post id the index target picked in the acting Replica. */
  readonly postId: string;
  /** The updated checkpoint the call resolved with. */
  readonly result: PatrolCheckpoint;
}

export type RecordedMutation = RecordedAppend | RecordedLedgerEdit | RecordedCheckpointUpdate;

export interface RecordedTrigger extends RecordedStepBase {
  readonly kind: 'triggerMergeRitual';
  readonly command: TriggerMergeRitualCommand;
}

/** A completed Merge Ritual: the release step that let its wait end, and what the ritual returned. */
export interface RecordedRitual extends RecordedStepBase {
  readonly kind: 'releaseRitual';
  readonly command: ReleaseRitualCommand;
  /** 0-based position among the scenario's completed rituals; equal to `window`. */
  readonly ordinal: number;
  /** The summary the ritual resolved with. */
  readonly summary: MergeRitualSummary;
  /** Time_Source values the engine read while the ritual completed (the design allows one: resolvedAt). */
  readonly timeValues: readonly EpochMillis[];
  /** getSnapshot() just before completion: both Peers resurrecting, the queues still full. */
  readonly before: EngineSnapshot;
  /** getSnapshot() just after completion. */
  readonly after: EngineSnapshot;
}

export type RecordedStep = RecordedSignalChange | RecordedMutation | RecordedTrigger | RecordedRitual;

export interface ScenarioRecording {
  readonly scenario: PartitionScenario;
  /** The harness the scenario ran on. */
  readonly harness: Harness;
  /** getSnapshot() before the first step: In_Sync. */
  readonly initial: EngineSnapshot;
  /** Every step in run order. The engine accepted each one. */
  readonly steps: readonly RecordedStep[];
  /** The Mutation steps, in run order. */
  readonly mutations: readonly RecordedMutation[];
  /** The completed rituals, in completion order: one per window. */
  readonly rituals: readonly RecordedRitual[];
  /** getSnapshot() after the last step. */
  readonly final: EngineSnapshot;
}

/**
 * Thrown by runScenario when the harness cannot run a scenario (not manual, not In_Sync) or when the
 * engine does not accept a step. Every step is valid by construction, so the second case is an
 * engine defect; the message names the step and the outcome.
 */
export class ScenarioError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScenarioError';
  }
}

/**
 * Runs the scenario on the harness (default: a new harness with manual ritual waits) and records
 * every step. The harness must use manual waits, have none pending, and be In_Sync. Throws a
 * ScenarioError when the engine rejects a step or a ritual does not wait for its release.
 */
export async function runScenario(
  scenario: PartitionScenario,
  harness: Harness = createHarness(),
): Promise<ScenarioRecording> {
  if (harness.delay.mode !== 'manual') {
    throw new ScenarioError('runScenario: the harness must use manual ritual waits (delayMode "manual").');
  }
  const initial = harness.engine.getSnapshot();
  if (harness.delay.pendingWaits() > 0 || !isInSync(initial)) {
    throw new ScenarioError('runScenario: the harness must start In_Sync, with no Merge Ritual wait pending.');
  }
  const steps: RecordedStep[] = [];
  const mutations: RecordedMutation[] = [];
  const rituals: RecordedRitual[] = [];
  for (const planned of scenarioSteps(scenario)) {
    const step = await harness.run(planned.command);
    const recorded = recordStep(planned, step, rituals.length);
    steps.push(recorded);
    if (recorded.kind === 'releaseRitual') rituals.push(recorded);
    else if (isRecordedMutation(recorded)) mutations.push(recorded);
  }
  if (harness.delay.pendingWaits() > 0) {
    throw new ScenarioError('runScenario: a Merge Ritual wait is still pending after the last step.');
  }
  return Object.freeze({
    scenario,
    harness,
    initial,
    steps: Object.freeze(steps),
    mutations: Object.freeze(mutations),
    rituals: Object.freeze(rituals),
    final: harness.engine.getSnapshot(),
  });
}

export function isRecordedMutation(step: RecordedStep): step is RecordedMutation {
  return step.kind === 'appendLedgerEntry' || step.kind === 'editLedgerMeta' || step.kind === 'updateCheckpoint';
}

/** Builds the record of one step, or throws a ScenarioError when the engine did not accept it. */
function recordStep(planned: PlannedStep, step: StepRecord, ritualsSoFar: number): RecordedStep {
  const { window, phase, command } = planned;
  const where = `window ${window + 1}, ${phase}, step ${step.index} ${describeCommand(command)}`;
  const base = { window, phase, step };
  switch (command.kind) {
    case 'severSignal':
    case 'restoreSignal': {
      if (step.kind !== 'severSignal' && step.kind !== 'restoreSignal') throw kindMismatch(where);
      resolvedValue(step.outcome, where);
      return Object.freeze({ ...base, kind: command.kind, command, peer: command.peer });
    }
    case 'appendLedgerEntry': {
      if (step.kind !== 'appendLedgerEntry') throw kindMismatch(where);
      const result = resolvedValue(step.outcome, where);
      return Object.freeze({ ...base, ...mutationFacts(command.peer, step), kind: command.kind, command, result });
    }
    case 'editLedgerMeta': {
      if (step.kind !== 'editLedgerMeta') throw kindMismatch(where);
      const result = resolvedValue(step.outcome, where);
      const entryId = targetIdOf(step, where);
      return Object.freeze({ ...base, ...mutationFacts(command.peer, step), kind: command.kind, command, entryId, result });
    }
    case 'updateCheckpoint': {
      if (step.kind !== 'updateCheckpoint') throw kindMismatch(where);
      const result = resolvedValue(step.outcome, where);
      const postId = targetIdOf(step, where);
      return Object.freeze({ ...base, ...mutationFacts(command.peer, step), kind: command.kind, command, postId, result });
    }
    case 'triggerMergeRitual': {
      if (step.kind !== 'triggerMergeRitual') throw kindMismatch(where);
      if (step.outcome.status !== 'pending') {
        throw new ScenarioError(
          `runScenario: ${where}: expected the Merge Ritual to start and wait for its release; ` +
            `the call ended ${describeOutcome(step.outcome)}.`,
        );
      }
      return Object.freeze({ ...base, kind: command.kind, command });
    }
    case 'releaseRitual': {
      if (step.kind !== 'releaseRitual') throw kindMismatch(where);
      const summary = resolvedValue(step.outcome, where);
      return Object.freeze({
        ...base,
        kind: command.kind,
        command,
        ordinal: ritualsSoFar,
        summary,
        timeValues: step.timeValues,
        before: step.before,
        after: step.after,
      });
    }
  }
}

/** The facts every recorded Mutation carries, read from the harness's step record. */
function mutationFacts(
  peer: DevicePeerId,
  step: StepRecord,
): Pick<RecordedMutationBase, 'peer' | 'clock' | 'timeValues' | 'delivery'> {
  const queued = step.after.peers[peer].pendingOpsCount > step.before.peers[peer].pendingOpsCount;
  return {
    peer,
    clock: step.after.peers[peer].logicalClock,
    timeValues: step.timeValues,
    delivery: queued ? 'queued' : 'live',
  };
}

function resolvedValue<T>(outcome: CallOutcome<T>, where: string): T {
  if (outcome.status === 'resolved') return outcome.value;
  throw new ScenarioError(`runScenario: ${where}: expected the engine to accept the call; it ended ${describeOutcome(outcome)}.`);
}

function targetIdOf(step: StepRecord, where: string): string {
  if (typeof step.targetId !== 'string') {
    throw new ScenarioError(`runScenario: ${where}: the index target resolved to ${String(step.targetId)}, not an id.`);
  }
  return step.targetId;
}

function describeOutcome(outcome: CallOutcome<unknown>): string {
  switch (outcome.status) {
    case 'resolved':
      return 'resolved';
    case 'pending':
      return 'pending';
    case 'skipped':
      return 'skipped (no Merge Ritual wait was pending)';
    case 'rejected': {
      const { error } = outcome;
      return `rejected (${error instanceof Error ? `${error.name}: ${error.message}` : String(error)})`;
    }
  }
}

/** The harness records each step under its command's kind, so this never happens; it lets TypeScript narrow the step. */
function kindMismatch(where: string): ScenarioError {
  return new ScenarioError(`runScenario: ${where}: the step record does not match the command.`);
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function otherPeerOf(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

function severCommand(peer: DevicePeerId): SeverSignalCommand {
  return Object.freeze({ kind: 'severSignal', peer });
}

function restoreCommand(peer: DevicePeerId): RestoreSignalCommand {
  return Object.freeze({ kind: 'restoreSignal', peer });
}

function ledgerEdit(peer: DevicePeerId, index: number, patch: LedgerMetaPatch): EditLedgerMetaCommand {
  return Object.freeze({ kind: 'editLedgerMeta', peer, target: Object.freeze({ by: 'index', index }), patch });
}

function checkpointUpdate(peer: DevicePeerId, index: number, patch: CheckpointPatch): UpdateCheckpointCommand {
  return Object.freeze({ kind: 'updateCheckpoint', peer, target: Object.freeze({ by: 'index', index }), patch });
}

function single(command: MutationCommand): readonly MutationCommand[] {
  return Object.freeze([command]);
}

/** The scenario, frozen, with a fast-check print method that lists its calls. */
function describedScenario(scenario: PartitionScenario): PartitionScenario {
  Object.defineProperty(scenario, fc.toStringMethod, { value: () => describeScenario(scenario) });
  return Object.freeze(scenario);
}
