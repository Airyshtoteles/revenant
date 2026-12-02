// Mock_Engine determinism property tests (design Testing Strategy): Properties 16, 17, and 18.
//
// The shared helpers come first: engine configurations to quantify over, twin harnesses whose
// engines share a configuration but not a Time_Source or a ritual wait, and a runner that gives
// two harnesses the same commands in lockstep, so that a property can compare what each engine
// did. One section per property follows, and the first line of each property test is its
// `Feature: revenant-foundation, Property N` tag. No test waits on a real timer: every engine
// reads a counting or scripted Time_Source, and its ritual wait settles only when the test
// releases it, or at once in immediate mode.

import fc from 'fast-check';
import { expect, test } from 'vitest';

import type {
  ConflictResolutionRecord,
  DevicePeerId,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  MergeRitualSummary,
  MockEngineConfig,
  PatrolCheckpoint,
  PeerSnapshot,
} from '../src/index';
import { MockRevenantEngine, RevenantEngineError } from '../src/index';
import { SEED_LEDGER_ENTRIES, SEED_LOGICAL_CLOCK, SEED_PATROL_CHECKPOINTS } from '../src/seed-data';
import type {
  CommandKind,
  CommandOf,
  CommandRunner,
  CommandSequenceOptions,
  EngineCommand,
  ReleaseRitualCommand,
  ResetSampleDataCommand,
  StepObserver,
} from './support/arbitraries';
import { describeCommand, engineCommandsArb, PEERS } from './support/arbitraries';
import type {
  CallOutcome,
  CommandResults,
  CountingListener,
  DelayMode,
  Harness,
  HarnessOptions,
  ManualDelay,
  SettledOutcome,
  StepRecord,
} from './support/harness';
import {
  createCountingListener,
  createHarness,
  createManualDelay,
  resolveTarget,
  SCENE_TIME_START,
  SCENE_TIME_STEP,
} from './support/harness';

// ---------------------------------------------------------------------------
// Shared helpers (Properties 16 to 18): configurations, twin harnesses, and lockstep runs
// ---------------------------------------------------------------------------

/** The latest first Time_Source value harnessOptionsArb draws: 1 January 2100, 00:00 UTC. */
const LATEST_TIME_START: EpochMillis = Date.UTC(2100, 0, 1);

/**
 * Engine configurations, as harness options: the Time_Source's first value and step, the Merge
 * Ritual duration (undefined leaves the 1500 ms default), and the wait mode. Three runs in four
 * use the manual wait, the only mode in which commands run during a Merge Ritual and a ritual can
 * fail; the immediate wait completes each ritual within its trigger step.
 */
const harnessOptionsArb: fc.Arbitrary<HarnessOptions> = fc.record({
  timeStart: fc.oneof(fc.constant(SCENE_TIME_START), fc.integer({ min: 0, max: LATEST_TIME_START })),
  timeStep: fc.oneof(fc.constant(SCENE_TIME_STEP), fc.integer({ min: 1, max: 3_600_000 })),
  mergeRitualDurationMs: fc.constantFrom(undefined, 0, 50, 1_500),
  delayMode: fc.oneof(
    { weight: 3, arbitrary: fc.constant<DelayMode>('manual') },
    { weight: 1, arbitrary: fc.constant<DelayMode>('immediate') },
  ),
});

/**
 * Options that recreate the configuration of `harness`'s engine: the same Merge Ritual duration,
 * a Time_Source with the same first value and step, and a wait in the same mode. The counting
 * listener (slot 0) is subscribed if it is subscribed on `harness` now.
 */
function harnessOptionsOf(harness: Harness): HarnessOptions {
  return {
    timeStart: harness.now.start,
    timeStep: harness.now.step,
    mergeRitualDurationMs: harness.config.mergeRitualDurationMs,
    delayMode: harness.delay.mode,
    subscribeListener: harness.listener.subscribed,
  };
}

/**
 * A new harness whose engine has the configuration of `harness`'s engine with `overrides`
 * applied, for example another Time_Source start. The twin has its own Time_Source and ritual
 * wait, so a command run on one engine never reads the other's Time_Source or settles its waits.
 */
function twinHarness(harness: Harness, overrides: HarnessOptions = {}): Harness {
  return createHarness({ ...harnessOptionsOf(harness), ...overrides });
}

/** A model that checks nothing, for runs that only bring an engine into a reachable state. */
const IGNORE_STEPS: StepObserver<StepRecord> = { onStep: () => undefined };

const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });

/** Two harnesses that receive the same commands, in this order. */
type HarnessPair = readonly [Harness, Harness];

/** One command's steps on both harnesses of a pair, in pair order. */
type StepPair = readonly [StepRecord, StepRecord];

/**
 * Gives both harnesses of a pair each command, the first harness and then the second, before the
 * next command: the `real` of fc.asyncModelRun for sequences from engineCommandsArb<StepPair>().
 * Each harness resolves index targets against its own engine, so engines in equal states edit the
 * same entities, and each releases or fails only its own ritual waits.
 */
class LockstepRunner implements CommandRunner<StepPair> {
  readonly pair: HarnessPair;

  constructor(pair: HarnessPair) {
    this.pair = pair;
  }

  async run(command: EngineCommand): Promise<StepPair> {
    const first = await this.pair[0].run(command);
    const second = await this.pair[1].run(command);
    return [first, second];
  }

  /** Releases ritual waits on both harnesses until neither has one pending, passing each step pair to `observer`. */
  async finishRituals(observer?: StepObserver<StepPair>): Promise<void> {
    while (this.pair.some((harness) => harness.delay.pendingWaits() > 0)) {
      const steps = await this.run(RELEASE_RITUAL);
      await observer?.onStep(steps);
    }
  }
}

/** A rejection as tests compare it: the error's name and message, and an engine error's code and field. */
interface ObservedError {
  readonly name: string;
  readonly message: string;
  readonly code: string | undefined;
  readonly field: string | undefined;
}

/** How a call ended, with the error reduced to an ObservedError and a pending ritual's Promise left out. */
type ObservedOutcome =
  | { readonly status: 'resolved'; readonly value: unknown }
  | { readonly status: 'rejected'; readonly error: ObservedError }
  | { readonly status: 'pending' | 'skipped' };

/**
 * What a test can observe of one step, in a form toStrictEqual compares across engines: the edit
 * target, how the call ended, the snapshot after it, the listener calls, and the Time_Source
 * values read. The step's position is left out, because harnesses with different histories
 * number their steps differently, and so is its `before` snapshot, the previous step's `after`.
 */
interface ObservedStep {
  readonly targetId: unknown;
  readonly outcome: ObservedOutcome;
  readonly after: EngineSnapshot;
  readonly notifications: number;
  readonly timeValues: readonly EpochMillis[];
}

function observeError(error: unknown): ObservedError {
  if (error instanceof RevenantEngineError) {
    return { name: error.name, message: error.message, code: error.code, field: error.field };
  }
  if (error instanceof Error) return { name: error.name, message: error.message, code: undefined, field: undefined };
  return { name: typeof error, message: fc.stringify(error), code: undefined, field: undefined };
}

function observeOutcome(outcome: CallOutcome<unknown>): ObservedOutcome {
  switch (outcome.status) {
    case 'resolved':
      return { status: 'resolved', value: outcome.value };
    case 'rejected':
      return { status: 'rejected', error: observeError(outcome.error) };
    case 'pending':
    case 'skipped':
      return { status: outcome.status };
  }
}

function observeStep(step: StepRecord): ObservedStep {
  return {
    targetId: step.targetId,
    outcome: observeOutcome(step.outcome),
    after: step.after,
    notifications: step.notifications,
    timeValues: step.timeValues,
  };
}

/**
 * Checks that both engines of a pair observed the same in one step (see ObservedStep). The first
 * harness's step is the actual value and the second's the expected one.
 */
function expectSameObservations([actual, expected]: StepPair): void {
  expect(observeStep(actual), `both engines after ${describeCommand(actual.command)}`).toStrictEqual(
    observeStep(expected),
  );
}

// ---------------------------------------------------------------------------
// Property 16: Reset restores the seed scene
// ---------------------------------------------------------------------------

/**
 * Runs of Property 16, twice the design's floor of 100. A run takes about 60 steps before the
 * reset and about 20 follow-up steps on each of two engines; 200 runs take about a second.
 */
const RESET_NUM_RUNS = 200;

const RESET_SAMPLE_DATA: ResetSampleDataCommand = Object.freeze({ kind: 'resetSampleData' });

/** The Logical_Clock stamp of the first accepted Mutation after construction or a reset. */
const FIRST_STAMP = SEED_LOGICAL_CLOCK + 1;

/**
 * The sequences before the reset under test: up to 40 items with frequent whole outages, so that
 * the reset meets Partitions, queued Pending_Ops, Conflicts from one or several merges, failed and
 * still running rituals, rejected calls, and earlier resets, accepted or rejected during a ritual.
 */
const SEQUENCE_OPTIONS: CommandSequenceOptions = { outageWeight: 3 };

/**
 * The follow-up after the reset: up to 10 items, outage-heavy so that it often creates Conflicts,
 * and without resets, so that every follow-up step belongs to the reset under test.
 */
const FOLLOW_UP_OPTIONS: CommandSequenceOptions = { maxLength: 10, outageWeight: 6, weights: { resetSampleData: 0 } };

function seedPeerSnapshot(peer: DevicePeerId): PeerSnapshot {
  return {
    peer,
    soulState: 'alive',
    ledgerEntries: SEED_LEDGER_ENTRIES,
    checkpoints: SEED_PATROL_CHECKPOINTS,
    pendingOpsCount: 0,
    logicalClock: SEED_LOGICAL_CLOCK,
  };
}

/**
 * The seed scene, written out from the Seed_Data instead of read from an engine: both Peers alive
 * at the seed clock (15) with the seed lists, no Pending_Ops, an empty Conflict_Audit_Log, and no
 * Merge Ritual (Requirement 21.1).
 */
const SEED_SCENE: EngineSnapshot = {
  peers: { 'device-a': seedPeerSnapshot('device-a'), 'device-b': seedPeerSnapshot('device-b') },
  conflictAuditLog: [],
  mergeRitualInProgress: false,
};

/** The acting Peer of an accepted Mutation step; undefined for every other step. */
function acceptedMutationPeer(step: StepRecord): DevicePeerId | undefined {
  switch (step.kind) {
    case 'appendLedgerEntry':
    case 'editLedgerMeta':
    case 'updateCheckpoint': {
      if (step.outcome.status !== 'resolved') return undefined;
      const { peer } = step.command;
      return PEERS.find((candidate) => candidate === peer);
    }
    default:
      return undefined;
  }
}

/** The first accepted Mutation step among `steps`, with its acting Peer. */
function firstAcceptedMutation(
  steps: readonly StepRecord[],
): { readonly step: StepRecord; readonly peer: DevicePeerId } | undefined {
  for (const step of steps) {
    const peer = acceptedMutationPeer(step);
    if (peer !== undefined) return { step, peer };
  }
  return undefined;
}

/** The entry an accepted appendLedgerEntry step created; undefined for every other step. */
function createdEntryOf(step: StepRecord): LedgerEntry | undefined {
  if (step.kind !== 'appendLedgerEntry' || step.outcome.status !== 'resolved') return undefined;
  return step.outcome.value;
}

/** The number of runs that reached each situation. Each must occur, so that no check is vacuous. */
interface ResetCoverage {
  /** The sequence left a Merge Ritual waiting, which was released before the reset. */
  ritualRunningAtEnd: number;
  /** The sequence held an accepted reset before the reset under test. */
  earlierReset: number;
  /** A Peer was undead when the reset ran. */
  undeadAtReset: number;
  /** A Pending_Op was queued when the reset ran. */
  pendingOpsAtReset: number;
  /** The Conflict_Audit_Log held records when the reset ran. */
  conflictsAtReset: number;
  /** The follow-up held an accepted Mutation, so the first-stamp check ran. */
  stampedAfterReset: number;
  /** The follow-up created an entry with an id that a replica held before the reset. */
  idReusedAfterReset: number;
  /** The follow-up created records although the log held records before the reset. */
  numberingRestarted: number;
}

test('Property 16: reset restores the seed scene', async () => {
  // Feature: revenant-foundation, Property 16: Reset restores the seed scene
  // **Validates: Requirements 21.6**
  const coverage: ResetCoverage = {
    ritualRunningAtEnd: 0,
    earlierReset: 0,
    undeadAtReset: 0,
    pendingOpsAtReset: 0,
    conflictsAtReset: 0,
    stampedAfterReset: 0,
    idReusedAfterReset: 0,
    numberingRestarted: 0,
  };
  await fc.assert(
    fc.asyncProperty(
      harnessOptionsArb,
      engineCommandsArb<StepRecord>(SEQUENCE_OPTIONS),
      engineCommandsArb<StepPair>(FOLLOW_UP_OPTIONS),
      async (options, sequence, followUp) => {
        // Any command sequence that leaves no Merge Ritual in progress. A ritual still waiting at
        // the end is released first, because a reset during a ritual is rejected (Requirement
        // 21.7, checked by Property 6).
        const harness = createHarness(options);
        await fc.asyncModelRun(() => ({ model: IGNORE_STEPS, real: harness }), sequence);
        const sequenceSteps = harness.steps;
        const ritualWasRunning = harness.delay.pendingWaits() > 0;
        await harness.finishRituals();
        const beforeReset = harness.engine.getSnapshot();
        expect(beforeReset.mergeRitualInProgress, 'a Merge Ritual in progress before the reset').toBe(false);

        const reset = await harness.run(RESET_SAMPLE_DATA);

        // resetSampleData() resolves, and the engine then holds a snapshot deep-equal to that of a
        // newly constructed engine with the same configuration (Requirement 21.6), and returns
        // the same Conflict_Audit_Log.
        expect(reset.outcome).toStrictEqual({ status: 'resolved', value: undefined });
        const held = harness.engine.getSnapshot();
        expect(held).toBe(reset.after);
        const fresh = new MockRevenantEngine(harness.config);
        expect(held).toStrictEqual(fresh.getSnapshot());
        expect(harness.engine.getConflictAuditLog()).toStrictEqual(fresh.getConflictAuditLog());

        // That snapshot is the seed scene: both Peers alive at the seed clock with the seed lists,
        // both queues empty, an empty Conflict_Audit_Log, and no Merge Ritual.
        expect(held).toStrictEqual(SEED_SCENE);
        for (const peer of PEERS) expect(harness.engine.getPendingOpsCount(peer), `${peer} Pending_Ops`).toBe(0);
        expect(harness.engine.getConflictAuditLog()).toBe(held.conflictAuditLog);

        // A reset is never a no-op (design C11): it publishes one new snapshot whatever the state
        // before it, so the subscribed listener runs once and reads that snapshot. It reads no
        // Time_Source (design: Identifiers and timestamps).
        expect(reset.after).not.toBe(reset.before);
        expect(reset.notifications).toBe(1);
        expect(harness.listener.seen.at(-1)).toBe(reset.after);
        expect(reset.timeValues).toStrictEqual([]);

        // From here on the reset engine behaves as a newly constructed engine with the same
        // configuration whose Time_Source returns the values the reset engine's returns next: no
        // counter survives a reset (design Data Models). Both engines run the follow-up in
        // lockstep and match after every step in results, rejections, snapshots, listener calls,
        // and timestamps, and again once no ritual is left waiting.
        const twin = twinHarness(harness, { timeStart: harness.now.peek() });
        const runner = new LockstepRunner([harness, twin]);
        const compare: StepObserver<StepPair> = { onStep: expectSameObservations };
        await fc.asyncModelRun(() => ({ model: compare, real: runner }), followUp);
        await runner.finishRituals(compare);
        expect(harness.engine.getSnapshot()).toStrictEqual(twin.engine.getSnapshot());
        expect(harness.engine.getConflictAuditLog()).toStrictEqual(twin.engine.getConflictAuditLog());

        // Clocks and ids start again from the seed scene: the first accepted Mutation is stamped
        // 16 (an append creates ledger-<peer>-16), and records are numbered from conflict-1,
        // whatever the clocks and the log held before the reset.
        const stepsAfterReset = harness.steps.slice(reset.index + 1);
        const firstMutation = firstAcceptedMutation(stepsAfterReset);
        if (firstMutation !== undefined) {
          const { step, peer } = firstMutation;
          expect(step.after.peers[peer].logicalClock, `${peer} clock after the first stamp`).toBe(FIRST_STAMP);
          const created = createdEntryOf(step);
          if (created !== undefined) expect(created.id).toBe(`ledger-${peer}-${FIRST_STAMP}`);
        }
        const recordIds = harness.engine.getConflictAuditLog().map((record) => record.id);
        expect(recordIds).toStrictEqual(recordIds.map((_, index) => `conflict-${index + 1}`));

        // Coverage tallies.
        const peersBeforeReset = PEERS.map((peer) => beforeReset.peers[peer]);
        const idsBeforeReset = new Set(peersBeforeReset.flatMap((peer) => peer.ledgerEntries.map((entry) => entry.id)));
        const idsCreatedAfterReset = stepsAfterReset.flatMap((step) => createdEntryOf(step)?.id ?? []);
        if (ritualWasRunning) coverage.ritualRunningAtEnd += 1;
        if (sequenceSteps.some((step) => step.kind === 'resetSampleData' && step.outcome.status === 'resolved')) {
          coverage.earlierReset += 1;
        }
        if (peersBeforeReset.some((peer) => peer.soulState === 'undead')) coverage.undeadAtReset += 1;
        if (peersBeforeReset.some((peer) => peer.pendingOpsCount > 0)) coverage.pendingOpsAtReset += 1;
        if (beforeReset.conflictAuditLog.length > 0) coverage.conflictsAtReset += 1;
        if (firstMutation !== undefined) coverage.stampedAfterReset += 1;
        if (idsCreatedAfterReset.some((id) => idsBeforeReset.has(id))) coverage.idReusedAfterReset += 1;
        if (beforeReset.conflictAuditLog.length > 0 && recordIds.length > 0) coverage.numberingRestarted += 1;
      },
    ),
    { numRuns: RESET_NUM_RUNS },
  );
  const tally = `runs reaching each situation, of ${RESET_NUM_RUNS}: ${JSON.stringify(coverage)}`;
  expect(Math.min(...Object.values(coverage)), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 17: Identical inputs give identical snapshots
// ---------------------------------------------------------------------------

/**
 * Runs of Property 17, twice the design's floor of 100. A run gives about 55 steps to each of two
 * engines and compares the engines after every step; 200 runs take about two seconds.
 */
const IDENTICAL_INPUTS_NUM_RUNS = 200;

/**
 * The sequences both engines receive: up to 40 items with frequent whole outages, so that runs
 * meet Partitions, Conflicts decided by the higher clock and by the device-b tie-break, Mutations
 * during a Merge Ritual held open by its wait, failed rituals, rejected calls, and resets.
 */
const IDENTICAL_INPUTS_OPTIONS: CommandSequenceOptions = { outageWeight: 3 };

/** How one call settles after its step, in both engines, in pair order. */
type LaterOutcomePair = readonly [Promise<CallOutcome<unknown>>, Promise<CallOutcome<unknown>>];

/**
 * How a step's call settles after the step: for a trigger whose manual wait was still pending
 * when the step ended, the Promise of its outcome; undefined for every other step.
 */
function laterOutcomeOf(step: StepRecord): Promise<CallOutcome<unknown>> | undefined {
  const { outcome } = step;
  return outcome.status === 'pending' ? outcome.result : undefined;
}

/**
 * Checks that both engines of a pair answer the synchronous reads alike: getConflictAuditLog(),
 * getPendingOpsCount(peer) for both Peers, and the number of pending ritual waits, which must
 * match for one releaseRitual command to release the same ritual in both.
 */
function expectSameReads([first, second]: HarnessPair, when: string): void {
  expect(first.engine.getConflictAuditLog(), `Conflict_Audit_Log ${when}`).toStrictEqual(
    second.engine.getConflictAuditLog(),
  );
  for (const peer of PEERS) {
    expect(first.engine.getPendingOpsCount(peer), `${peer} Pending_Ops ${when}`).toBe(
      second.engine.getPendingOpsCount(peer),
    );
  }
  expect(first.delay.pendingWaits(), `pending ritual waits ${when}`).toBe(second.delay.pendingWaits());
}

/**
 * The model of Property 17's lockstep runs. After each command it checks that both engines
 * observed the same (expectSameObservations), that each engine still holds the snapshot its step
 * ended with, so the second engine's call left the first alone, and that both answer the
 * synchronous reads alike. It keeps the trigger calls still pending when their step ended, so
 * that the test can compare how they settle once no ritual is left waiting.
 */
class IdenticalInputsCheck implements StepObserver<StepPair> {
  readonly #pair: HarnessPair;
  readonly #laterOutcomes: LaterOutcomePair[] = [];

  constructor(pair: HarnessPair) {
    this.#pair = pair;
  }

  onStep(steps: StepPair): void {
    expectSameObservations(steps);
    const [first, second] = this.#pair;
    const [firstStep, secondStep] = steps;
    const when = `after ${describeCommand(firstStep.command)}`;
    expect(first.engine.getSnapshot(), `first engine ${when}`).toBe(firstStep.after);
    expect(second.engine.getSnapshot(), `second engine ${when}`).toBe(secondStep.after);
    expectSameReads(this.#pair, when);
    const firstLater = laterOutcomeOf(firstStep);
    const secondLater = laterOutcomeOf(secondStep);
    if (firstLater !== undefined && secondLater !== undefined) this.#laterOutcomes.push([firstLater, secondLater]);
  }

  /**
   * Checks that each kept trigger call settled alike in both engines, and returns how many calls
   * it compared. It throws while a ritual wait is pending, because a kept call may not have
   * settled yet.
   */
  async expectSameLaterOutcomes(): Promise<number> {
    if (this.#pair.some((harness) => harness.delay.pendingWaits() > 0)) {
      throw new Error('IdenticalInputsCheck: a ritual wait is still pending; finish the rituals first.');
    }
    for (const [first, second] of this.#laterOutcomes) {
      expect(observeOutcome(await first), 'a trigger call after its step').toStrictEqual(
        observeOutcome(await second),
      );
    }
    return this.#laterOutcomes.length;
  }
}

/** The number of runs that reached each situation. Each must occur, so that no comparison is vacuous. */
interface IdenticalInputsCoverage {
  /** A Peer accepted a Mutation while Partitioned, so it queued a Pending_Op. */
  partitioned: number;
  /** A Merge Ritual created Conflict records. */
  conflicts: number;
  /** A Conflict had equal clocks, so the device-b tie-break decided it. */
  tieBreaks: number;
  /** A Mutation was accepted while a Merge Ritual was held open by its manual wait. */
  ritualHeldOpen: number;
  /** A trigger call settled after its step, so the later outcomes were compared. */
  laterOutcomes: number;
  /** A Merge Ritual completed. */
  ritualCompleted: number;
  /** A failRitual step ended a Merge Ritual without merging. */
  ritualFailed: number;
  /** The sequence left a Merge Ritual waiting, so the closing release steps were compared too. */
  ritualLeftWaiting: number;
  /** A call was rejected with a RevenantEngineError. */
  rejection: number;
  /** A resetSampleData() call was accepted. */
  reset: number;
  /** The run used the immediate wait, so each ritual completed within its trigger step. */
  immediateWait: number;
}

test('Property 17: identical inputs give identical snapshots', async () => {
  // Feature: revenant-foundation, Property 17: Identical inputs give identical snapshots
  // **Validates: Requirements 30.1**
  const coverage: IdenticalInputsCoverage = {
    partitioned: 0,
    conflicts: 0,
    tieBreaks: 0,
    ritualHeldOpen: 0,
    laterOutcomes: 0,
    ritualCompleted: 0,
    ritualFailed: 0,
    ritualLeftWaiting: 0,
    rejection: 0,
    reset: 0,
    immediateWait: 0,
  };
  await fc.assert(
    fc.asyncProperty(
      harnessOptionsArb,
      engineCommandsArb<StepPair>(IDENTICAL_INPUTS_OPTIONS),
      async (options, sequence) => {
        // Two engines constructed with the same configuration (Merge Ritual duration and wait
        // mode), each with its own Time_Source that returns the same sequence of values. They are
        // separate engines, so no comparison sets an engine against itself, and they start from
        // deep-equal snapshots.
        const first = createHarness(options);
        const second = twinHarness(first);
        expect(second.engine).not.toBe(first.engine);
        expect(second.now.read).not.toBe(first.now.read);
        expect(first.engine.getSnapshot(), 'snapshots before any call').toStrictEqual(second.engine.getSnapshot());

        // Both receive the same calls in the same order, with ritual waits released at the same
        // points: the runner gives each command to the first engine and then to the second, and a
        // releaseRitual or failRitual command settles the oldest wait of each. After every call
        // both hold deep-equal snapshots, and the call resolved with deep-equal values in both or
        // was rejected in both with the same error name, message, code, and field (Requirement
        // 30.1). Both also edited the same target, read the same Time_Source values, notified the
        // listener alike, and answer the synchronous reads alike. A ritual still waiting at the
        // end is released in both, under the same checks.
        const runner = new LockstepRunner([first, second]);
        const check = new IdenticalInputsCheck(runner.pair);
        await fc.asyncModelRun(() => ({ model: check, real: runner }), sequence);
        const ritualLeftWaiting = first.delay.pendingWaits() > 0;
        await runner.finishRituals(check);

        // With no ritual left waiting, the engines hold deep-equal snapshots, have read the same
        // Time_Source values and requested the same ritual waits over the whole run, and every
        // trigger call that outlived its step settled alike in both.
        expect(first.engine.getSnapshot(), 'snapshots at the end').toStrictEqual(second.engine.getSnapshot());
        expectSameReads(runner.pair, 'at the end');
        expect(first.now.values, 'Time_Source values of the run').toStrictEqual(second.now.values);
        expect(first.delay.requested, 'ritual waits of the run').toStrictEqual(second.delay.requested);
        const laterOutcomes = await check.expectSameLaterOutcomes();

        // Coverage tallies, over the first engine's steps; the second engine's steps matched them.
        const steps = first.steps;
        const records = steps.flatMap((step) => step.after.conflictAuditLog);
        if (steps.some((step) => PEERS.some((peer) => step.after.peers[peer].pendingOpsCount > 0))) {
          coverage.partitioned += 1;
        }
        if (records.length > 0) coverage.conflicts += 1;
        if (records.some((record) => record.clockA === record.clockB)) coverage.tieBreaks += 1;
        if (steps.some((step) => step.before.mergeRitualInProgress && acceptedMutationPeer(step) !== undefined)) {
          coverage.ritualHeldOpen += 1;
        }
        if (laterOutcomes > 0) coverage.laterOutcomes += 1;
        const ritualCompleted = steps.some(
          (step) =>
            (step.kind === 'triggerMergeRitual' || step.kind === 'releaseRitual') && step.outcome.status === 'resolved',
        );
        if (ritualCompleted) coverage.ritualCompleted += 1;
        if (steps.some((step) => step.kind === 'failRitual' && step.outcome.status === 'rejected')) {
          coverage.ritualFailed += 1;
        }
        if (ritualLeftWaiting) coverage.ritualLeftWaiting += 1;
        const engineRejection = steps.some(
          (step) => step.outcome.status === 'rejected' && step.outcome.error instanceof RevenantEngineError,
        );
        if (engineRejection) coverage.rejection += 1;
        if (steps.some((step) => step.kind === 'resetSampleData' && step.outcome.status === 'resolved')) {
          coverage.reset += 1;
        }
        if (first.delay.mode === 'immediate') coverage.immediateWait += 1;
      },
    ),
    { numRuns: IDENTICAL_INPUTS_NUM_RUNS },
  );
  const tally = `runs reaching each situation, of ${IDENTICAL_INPUTS_NUM_RUNS}: ${JSON.stringify(coverage)}`;
  expect(Math.min(...Object.values(coverage)), tally).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 18: Wall-clock time never influences clocks, ids, or merge outcomes
// ---------------------------------------------------------------------------
//
// Two engines with the same configuration receive the same calls. One reads a counting
// Time_Source that runs forwards in odd numbers. The other reads a scripted Time_Source that runs
// backwards, repeats values, or jumps across decades, so a later call can carry an earlier
// timestamp. After every call the engines must agree on everything except the timestamps, and
// each engine's timestamps must come from the Seed_Data or from the value its own Time_Source
// returned for the call that set them. The shared Harness builds its own counting Time_Source,
// which only counts up, so the scripted engine runs in a ScriptedClockHarness that repeats
// Harness.run.

/**
 * Runs of Property 18, twice the design's floor of 100. A run gives about 55 steps to each of two
 * engines and compares them after every step; 200 runs take about four seconds.
 */
const WALL_CLOCK_NUM_RUNS = 200;

/**
 * The sequences both engines receive: as for Property 17, up to 40 items with frequent whole
 * outages, so that runs meet Conflicts on checkpoints and ledger entries, the device-b tie-break,
 * Mutations during a Merge Ritual held open by its wait, failed rituals, rejected calls, and resets.
 */
const WALL_CLOCK_OPTIONS: CommandSequenceOptions = { outageWeight: 3 };

const ONE_HOUR_MS = 3_600_000;
const ONE_DAY_MS = 24 * ONE_HOUR_MS;

/** Every timestamp in the Seed_Data: the seed entries' createdAt and the seed checkpoints' updatedAt, all whole minutes. */
const SEED_TIMESTAMPS: ReadonlySet<EpochMillis> = new Set([
  ...SEED_LEDGER_ENTRIES.map((entry) => entry.createdAt),
  ...SEED_PATROL_CHECKPOINTS.map((checkpoint) => checkpoint.updatedAt),
]);

/** The createdAt of each seed entry, by id. */
const SEED_CREATED_AT: ReadonlyMap<string, EpochMillis> = new Map(
  SEED_LEDGER_ENTRIES.map((entry): [string, EpochMillis] => [entry.id, entry.createdAt]),
);

/** Each seed checkpoint, by id. */
const SEED_CHECKPOINTS: ReadonlyMap<string, PatrolCheckpoint> = new Map(
  SEED_PATROL_CHECKPOINTS.map((checkpoint): [string, PatrolCheckpoint] => [checkpoint.id, checkpoint]),
);

// --- Two Time_Sources whose values are distinct from each other and from the seed timestamps ---

/**
 * Engine configurations from harnessOptionsArb with an odd first Time_Source value and an even
 * step, so the counting Time_Source returns odd numbers only. A seed timestamp is a whole minute,
 * so a multiple of 4, and the scripted Time_Source returns numbers that are 2 more than a multiple
 * of 4 or lie halfway between two whole numbers. No value of either source is therefore a seed
 * timestamp or a value of the other source.
 */
const oddCountingOptionsArb: fc.Arbitrary<HarnessOptions> = harnessOptionsArb.map((options) => {
  const start = options.timeStart ?? SCENE_TIME_START;
  const step = options.timeStep ?? SCENE_TIME_STEP;
  return { ...options, timeStart: start + 1 - (start % 2), timeStep: step + (step % 2) };
});

/** 4 * q + 2 for a whole q from `min` to `max`: never odd and never a multiple of 4. */
function twoAboveMultipleOfFourArb(min: number, max: number): fc.Arbitrary<EpochMillis> {
  return fc.integer({ min, max }).map((q) => 4 * q + 2);
}

/**
 * Values of the scripted Time_Source. The Time_Source contract asks only for finite numbers
 * (design C11), so besides realistic times this includes values Date.now() never returns. Mostly
 * within an hour of a seed timestamp, so that created entries sort between seeded ones; also any
 * time from 1970 to 2100, times before 1970, and times halfway between two whole milliseconds.
 */
const scriptedTimeArb: fc.Arbitrary<EpochMillis> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc
      .tuple(fc.constantFrom(...SEED_TIMESTAMPS), twoAboveMultipleOfFourArb(-ONE_HOUR_MS / 4, ONE_HOUR_MS / 4 - 1))
      .map(([seed, offset]) => seed + offset),
  },
  { weight: 2, arbitrary: twoAboveMultipleOfFourArb(0, LATEST_TIME_START / 4 - 1) },
  { weight: 1, arbitrary: twoAboveMultipleOfFourArb(-LATEST_TIME_START / 4, -1) },
  { weight: 1, arbitrary: fc.integer({ min: 0, max: LATEST_TIME_START }).map((ms) => ms + 0.5) },
);

/**
 * How a scripted Time_Source picks its values. `count` returns first, first + step,
 * first + 2 * step, and so on, running backwards when `step` is negative. `cycle` returns `values`
 * in turn and starts again from the first after the last.
 */
type TimeScript =
  | { readonly kind: 'count'; readonly first: EpochMillis; readonly step: number }
  | { readonly kind: 'cycle'; readonly values: readonly EpochMillis[] };

/**
 * Scripted Time_Sources. Most disagree with the order of the calls, so that a later call can carry
 * an earlier timestamp: one runs backwards by up to an hour per call; one repeats one to three
 * values in turn, so that many stamps share a value; and one jumps between four to sixteen values
 * in turn, back and forth across decades and around the seed night. The rest count forwards at
 * another pace than the counting Time_Source. Every step is a multiple of 4, so each value keeps
 * the form of `first`.
 */
const timeScriptArb: fc.Arbitrary<TimeScript> = fc.oneof(
  {
    weight: 2,
    arbitrary: fc
      .tuple(scriptedTimeArb, fc.integer({ min: 1, max: ONE_HOUR_MS / 4 }))
      .map(([first, quarters]): TimeScript => ({ kind: 'count', first, step: -4 * quarters })),
  },
  {
    weight: 2,
    arbitrary: fc
      .array(scriptedTimeArb, { minLength: 1, maxLength: 3 })
      .map((values): TimeScript => ({ kind: 'cycle', values })),
  },
  {
    weight: 2,
    arbitrary: fc
      .array(scriptedTimeArb, { minLength: 4, maxLength: 16 })
      .map((values): TimeScript => ({ kind: 'cycle', values })),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(scriptedTimeArb, fc.integer({ min: 1, max: ONE_HOUR_MS / 4 }))
      .map(([first, quarters]): TimeScript => ({ kind: 'count', first, step: 4 * quarters })),
  },
);

/** A Time_Source that follows a TimeScript and records every value it returns. */
interface ScriptedTimeSource {
  /** The function to pass to the engine as `now`. */
  readonly read: () => EpochMillis;
  /** Number of calls so far. */
  readonly calls: number;
  /** Every value returned so far, in call order (a frozen copy). */
  readonly values: readonly EpochMillis[];
}

function createScriptedTimeSource(script: TimeScript): ScriptedTimeSource {
  const values: EpochMillis[] = [];
  const valueAt = (index: number): EpochMillis => {
    if (script.kind === 'count') return script.first + index * script.step;
    const value = script.values[index % script.values.length];
    if (value === undefined) throw new RangeError('ScriptedTimeSource: a cycle needs at least one value.');
    return value;
  };
  return {
    read: () => {
      const value = valueAt(values.length);
      values.push(value);
      return value;
    },
    get calls() {
      return values.length;
    },
    get values() {
      return Object.freeze([...values]);
    },
  };
}

// --- A harness for the engine with the scripted Time_Source ---

/** The engine methods that take a Peer, with every argument typed unknown, as in support/harness.ts. */
interface UncheckedPeerCalls {
  severSignal(peer: unknown): Promise<void>;
  restoreSignal(peer: unknown): Promise<void>;
  getPendingOpsCount(peer: unknown): number;
  appendLedgerEntry(peer: unknown, input: unknown): Promise<LedgerEntry>;
  editLedgerMeta(peer: unknown, entryId: unknown, patch: unknown): Promise<LedgerEntry>;
  updateCheckpoint(peer: unknown, postId: unknown, patch: unknown): Promise<PatrolCheckpoint>;
}

/** A step's command, edit target, and outcome: a StepRecord without the snapshots and counts the harness adds. */
type StepCall = {
  [K in CommandKind]: {
    readonly kind: K;
    readonly command: CommandOf<K>;
    readonly targetId: unknown;
    readonly outcome: CallOutcome<CommandResults[K]>;
  };
}[CommandKind];

const RESOLVED_VOID: SettledOutcome<void> = Object.freeze({ status: 'resolved', value: undefined });
const SKIPPED: CallOutcome<never> = Object.freeze({ status: 'skipped' });

/** Calls `call` and settles its Promise into an outcome; a synchronous throw becomes a rejection. */
function settledOutcome<T>(call: () => Promise<T>): Promise<SettledOutcome<T>> {
  let promise: Promise<T>;
  try {
    promise = call();
  } catch (error) {
    const rejection: SettledOutcome<T> = { status: 'rejected', error };
    return Promise.resolve(rejection);
  }
  return promise.then(
    (value): SettledOutcome<T> => ({ status: 'resolved', value }),
    (error: unknown): SettledOutcome<T> => ({ status: 'rejected', error }),
  );
}

function settledOutcomeSync<T>(call: () => T): SettledOutcome<T> {
  try {
    return { status: 'resolved', value: call() };
  } catch (error) {
    return { status: 'rejected', error };
  }
}

function unknownCommandKind(command: never): never {
  throw new Error(`ScriptedClockHarness: unknown command ${JSON.stringify(command)}.`);
}

/**
 * Runs commands on an engine whose Time_Source follows a TimeScript, with the step records of the
 * shared Harness: edit targets resolved with resolveTarget against the acting Peer's replica in
 * the `before` snapshot, manual or immediate ritual waits, a pending outcome for a trigger whose
 * manual wait is still pending, and a counting listener in slot 0. Await each step before the next.
 */
class ScriptedClockHarness implements CommandRunner<StepRecord> {
  readonly engine: MockRevenantEngine;
  readonly config: MockEngineConfig;
  readonly now: ScriptedTimeSource;
  readonly delay: ManualDelay;
  /** The notification-counting listener, slot 0. */
  readonly listener: CountingListener;
  readonly #unchecked: UncheckedPeerCalls;
  readonly #listeners: CountingListener[];
  #stepCount = 0;

  /**
   * A harness whose engine has the configuration of `harness`'s engine (the same Merge Ritual
   * duration), with the scripted Time_Source and its own ritual wait in the same mode. The counting
   * listener is subscribed if it is subscribed on `harness` now.
   */
  constructor(harness: Harness, script: TimeScript) {
    this.now = createScriptedTimeSource(script);
    this.delay = createManualDelay(harness.delay.mode);
    this.config = Object.freeze({ ...harness.config, now: this.now.read, delay: this.delay.wait });
    this.engine = new MockRevenantEngine(this.config);
    this.#unchecked = this.engine;
    this.listener = createCountingListener(this.engine);
    this.#listeners = [this.listener];
    if (harness.listener.subscribed) this.listener.subscribe();
  }

  async run(command: EngineCommand): Promise<StepRecord> {
    const before = this.engine.getSnapshot();
    const notificationsBefore = this.listener.count;
    const timeCallsBefore = this.now.calls;
    const call = await this.#call(command, before);
    const step: StepRecord = Object.freeze({
      ...call,
      index: this.#stepCount,
      before,
      after: this.engine.getSnapshot(),
      notifications: this.listener.count - notificationsBefore,
      timeValues: Object.freeze(this.now.values.slice(timeCallsBefore)),
    });
    this.#stepCount += 1;
    return step;
  }

  async #call(command: EngineCommand, before: EngineSnapshot): Promise<StepCall> {
    const engine = this.#unchecked;
    switch (command.kind) {
      case 'severSignal':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: await settledOutcome(() => engine.severSignal(command.peer)),
        };
      case 'restoreSignal':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: await settledOutcome(() => engine.restoreSignal(command.peer)),
        };
      case 'getPendingOpsCount':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: settledOutcomeSync(() => engine.getPendingOpsCount(command.peer)),
        };
      case 'appendLedgerEntry':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: await settledOutcome(() => engine.appendLedgerEntry(command.peer, command.input)),
        };
      case 'editLedgerMeta': {
        const targetId = resolveTarget(before, command.peer, 'ledger-entry', command.target);
        return {
          kind: command.kind,
          command,
          targetId,
          outcome: await settledOutcome(() => engine.editLedgerMeta(command.peer, targetId, command.patch)),
        };
      }
      case 'updateCheckpoint': {
        const targetId = resolveTarget(before, command.peer, 'patrol-checkpoint', command.target);
        return {
          kind: command.kind,
          command,
          targetId,
          outcome: await settledOutcome(() => engine.updateCheckpoint(command.peer, targetId, command.patch)),
        };
      }
      case 'triggerMergeRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#trigger() };
      case 'releaseRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#endRitualWait('release') };
      case 'failRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#endRitualWait('fail') };
      case 'resetSampleData':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: await settledOutcome(() => this.engine.resetSampleData()),
        };
      case 'subscribe':
        this.#listenerAt(command.slot).subscribe();
        return { kind: command.kind, command, targetId: undefined, outcome: RESOLVED_VOID };
      case 'unsubscribe':
        this.#listenerAt(command.slot).unsubscribe();
        return { kind: command.kind, command, targetId: undefined, outcome: RESOLVED_VOID };
      default:
        return unknownCommandKind(command);
    }
  }

  async #trigger(): Promise<CallOutcome<MergeRitualSummary>> {
    const result = settledOutcome(() => this.engine.triggerMergeRitual());
    // In manual mode, a ritual in progress after the call waits for a later releaseRitual or failRitual step.
    if (this.delay.mode === 'manual' && this.engine.getSnapshot().mergeRitualInProgress) {
      return { status: 'pending', result };
    }
    return result;
  }

  async #endRitualWait(ending: 'release' | 'fail'): Promise<CallOutcome<MergeRitualSummary>> {
    if (this.delay.pendingWaits() === 0) return SKIPPED;
    if (!this.engine.getSnapshot().mergeRitualInProgress) {
      throw new Error('ScriptedClockHarness: a Merge Ritual wait is pending, but no Merge Ritual is in progress.');
    }
    // During a ritual, triggerMergeRitual() returns that ritual's Promise and changes nothing.
    const ritual = settledOutcome(() => this.engine.triggerMergeRitual());
    if (ending === 'release') this.delay.releaseNext();
    else this.delay.rejectNext();
    return ritual;
  }

  #listenerAt(slot: number): CountingListener {
    if (!Number.isSafeInteger(slot) || slot < 0) {
      throw new RangeError(`ScriptedClockHarness: slot must be a whole number, 0 or more; received ${slot}.`);
    }
    let listener = this.#listeners[slot];
    while (listener === undefined) {
      this.#listeners.push(createCountingListener(this.engine));
      listener = this.#listeners[slot];
    }
    return listener;
  }
}

/**
 * Gives each command to the counting engine and then to the scripted engine before the next
 * command, as LockstepRunner does for two harnesses: the `real` of fc.asyncModelRun.
 */
class WallClockRunner implements CommandRunner<StepPair> {
  readonly counting: Harness;
  readonly scripted: ScriptedClockHarness;

  constructor(counting: Harness, scripted: ScriptedClockHarness) {
    this.counting = counting;
    this.scripted = scripted;
  }

  async run(command: EngineCommand): Promise<StepPair> {
    const first = await this.counting.run(command);
    const second = await this.scripted.run(command);
    return [first, second];
  }

  /** Releases ritual waits on both engines until neither has one pending, passing each step pair to `observer`. */
  async finishRituals(observer: StepObserver<StepPair>): Promise<void> {
    while (this.counting.delay.pendingWaits() > 0 || this.scripted.delay.pendingWaits() > 0) {
      await observer.onStep(await this.run(RELEASE_RITUAL));
    }
  }
}

// --- Comparing without timestamps ---

/** The fields Property 18 removes before comparing: the timestamps the Time_Source supplies. */
const TIMESTAMP_FIELDS: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'resolvedAt']);

/** A copy of the value without any createdAt, updatedAt, or resolvedAt property, at any depth. */
function withoutTimestamps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutTimestamps);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !TIMESTAMP_FIELDS.has(key))
      .map(([key, child]) => [key, withoutTimestamps(child)]),
  );
}

function byId(x: { readonly id: string }, y: { readonly id: string }): number {
  return x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
}

/**
 * The snapshot as Property 18 compares it: each ledger list sorted by id (UTF-16 code units),
 * then every timestamp removed. The canonical ledger order starts with createdAt (DD-10), so
 * engines with different Time_Sources may list the same entries in different orders. Checkpoints
 * keep their canonical order by id and the Conflict_Audit_Log its creation order, neither of
 * which depends on timestamps.
 */
function untimedSnapshot(snapshot: EngineSnapshot): unknown {
  const peers = Object.fromEntries(
    PEERS.map((peer) => {
      const replica = snapshot.peers[peer];
      return [peer, { ...replica, ledgerEntries: [...replica.ledgerEntries].sort(byId) }];
    }),
  );
  return withoutTimestamps({ ...snapshot, peers });
}

/**
 * What Property 18 compares of one step: the edit target, how the call ended (a resolved value
 * without its timestamps), the snapshot after it as untimedSnapshot gives it, the listener calls,
 * and the number of Time_Source values the step read.
 */
interface UntimedStep {
  readonly targetId: unknown;
  readonly outcome: ObservedOutcome;
  readonly after: unknown;
  readonly notifications: number;
  readonly timeReads: number;
}

function untimedStep(step: StepRecord): UntimedStep {
  const outcome = observeOutcome(step.outcome);
  return {
    targetId: step.targetId,
    outcome: outcome.status === 'resolved' ? { status: 'resolved', value: withoutTimestamps(outcome.value) } : outcome,
    after: untimedSnapshot(step.after),
    notifications: step.notifications,
    timeReads: step.timeValues.length,
  };
}

// --- Where each timestamp comes from ---

/** A timestamp that differs from the one its origin supplied. */
interface TimestampMismatch {
  readonly where: string;
  readonly actual: unknown;
  readonly expected: unknown;
}

/** The key of one checkpoint edit: the post, and the Peer and Logical_Clock it was stamped with. */
function checkpointEditKey(postId: string, peer: DevicePeerId, clock: number): string {
  return `${postId} ${peer} ${clock}`;
}

/** The one Time_Source value a call that sets a timestamp read. */
function onlyTimeValue(step: StepRecord, label: string): EpochMillis {
  expect(step.timeValues, `${label}: the Time_Source values the call read`).toHaveLength(1);
  const [value] = step.timeValues;
  if (value === undefined) throw new Error(`${label}: the call read no Time_Source value.`);
  return value;
}

/**
 * Where each timestamp in one engine's snapshots must come from (Requirement 30.2). The Seed_Data
 * supplies the createdAt of seed entries and the edit metadata of checkpoints that no Peer has
 * edited since construction or the last reset. Every other timestamp is the Time_Source value read
 * by the call that set it, which noteStep records as the calls run: the createdAt of each created
 * entry by id, the updatedAt of each checkpoint edit by post, Peer, and Logical_Clock stamp, and
 * the resolvedAt of each record by id. A reset forgets them, because ids and stamps start again.
 */
class TimestampOrigins {
  readonly #label: string;
  readonly #createdAt = new Map<string, EpochMillis>();
  readonly #updatedAt = new Map<string, EpochMillis>();
  readonly #resolvedAt = new Map<string, EpochMillis>();

  constructor(label: string) {
    this.#label = label;
  }

  /** The value updateCheckpoint(peer, postId, ...) read when stamped `clock`, if this engine accepted it since the last reset. */
  editTime(postId: string, peer: DevicePeerId, clock: number): EpochMillis | undefined {
    return this.#updatedAt.get(checkpointEditKey(postId, peer, clock));
  }

  /**
   * Records the timestamp the step's call set: a created entry's createdAt, an edited checkpoint's
   * updatedAt, or the resolvedAt of the records of a Merge Ritual that completed in the step. Each
   * such call read the Time_Source exactly once, and the timestamp is that value, unchanged.
   */
  noteStep(step: StepRecord): void {
    const label = `${this.#label}, ${describeCommand(step.command)}`;
    switch (step.kind) {
      case 'appendLedgerEntry': {
        if (step.outcome.status !== 'resolved') return;
        const entry = step.outcome.value;
        const value = onlyTimeValue(step, label);
        expect(entry.createdAt, `${label}: createdAt of the created entry`).toBe(value);
        this.#createdAt.set(entry.id, value);
        return;
      }
      case 'updateCheckpoint': {
        if (step.outcome.status !== 'resolved') return;
        const checkpoint = step.outcome.value;
        const value = onlyTimeValue(step, label);
        expect(checkpoint.updatedAt, `${label}: updatedAt of the edited checkpoint`).toBe(value);
        this.#updatedAt.set(checkpointEditKey(checkpoint.id, checkpoint.deviceId, checkpoint.logicalClock), value);
        return;
      }
      case 'triggerMergeRitual':
      case 'releaseRitual': {
        if (step.outcome.status !== 'resolved') return;
        const value = onlyTimeValue(step, label);
        for (const record of step.outcome.value.conflicts) {
          expect(record.resolvedAt, `${label}: resolvedAt of ${record.id}`).toBe(value);
          this.#resolvedAt.set(record.id, value);
        }
        return;
      }
      case 'resetSampleData':
        if (step.outcome.status === 'resolved') {
          this.#createdAt.clear();
          this.#updatedAt.clear();
          this.#resolvedAt.clear();
        }
        return;
      default:
        return;
    }
  }

  /**
   * Checks every timestamp in the snapshot. A seed entry keeps its seed createdAt, and a created
   * entry has the value its append read. A checkpoint carries either the metadata of an edit
   * recorded since the last reset, with the value that edit read, or else all of its seed
   * metadata. A record has the value its Merge Ritual read. So every timestamp that does not come
   * from the Seed_Data is a value this engine's own Time_Source returned, for the call that set it.
   */
  checkSnapshot(snapshot: EngineSnapshot, when: string): void {
    const mismatches: TimestampMismatch[] = [];
    const compare = (where: string, actual: unknown, expected: unknown): void => {
      if (!Object.is(actual, expected)) mismatches.push({ where, actual, expected });
    };
    for (const peer of PEERS) {
      const replica = snapshot.peers[peer];
      for (const entry of replica.ledgerEntries) {
        const expected = SEED_CREATED_AT.get(entry.id) ?? this.#createdAt.get(entry.id);
        compare(`createdAt of ${entry.id} in the ${peer} replica`, entry.createdAt, expected);
      }
      for (const checkpoint of replica.checkpoints) {
        const where = `${checkpoint.id} in the ${peer} replica`;
        const editValue = this.editTime(checkpoint.id, checkpoint.deviceId, checkpoint.logicalClock);
        if (editValue !== undefined) {
          compare(`updatedAt of ${where}`, checkpoint.updatedAt, editValue);
        } else {
          const seed = SEED_CHECKPOINTS.get(checkpoint.id);
          compare(`deviceId of ${where}`, checkpoint.deviceId, seed?.deviceId);
          compare(`logicalClock of ${where}`, checkpoint.logicalClock, seed?.logicalClock);
          compare(`updatedAt of ${where}`, checkpoint.updatedAt, seed?.updatedAt);
        }
      }
    }
    for (const record of snapshot.conflictAuditLog) {
      compare(`resolvedAt of ${record.id}`, record.resolvedAt, this.#resolvedAt.get(record.id));
    }
    expect(mismatches, `${this.#label}: timestamps from neither the Seed_Data nor the call that set them, ${when}`).toStrictEqual(
      [],
    );
  }
}

// --- Coverage ---

/** The number of runs that reached each situation. Each must occur, so that no check is vacuous. */
interface WallClockCoverage {
  /** A Merge Ritual completed, so both engines merged and each read a resolvedAt. */
  ritualCompleted: number;
  /** A Merge Ritual created Conflict records. */
  conflicts: number;
  /** A Conflict had equal clocks, so the device-b tie-break decided it. */
  tieBreaks: number;
  /**
   * The two edits of a checkpoint Conflict read their timestamps in opposite orders in the two
   * engines, so a merge that compared timestamps would have picked different winners.
   */
  conflictTimesDisagree: number;
  /** A merge wrote a Pending_Op's edit metadata into a checkpoint, so an updatedAt travelled through a merge. */
  checkpointMetadataMerged: number;
  /** The two engines listed a replica's ledger entries in different orders. */
  ledgerOrderDiffered: number;
  /** A call set a timestamp after an accepted reset, when ids and stamps start again. */
  stampedAfterReset: number;
  /** The scripted Time_Source returned a value earlier than the one before. */
  timeRanBackwards: number;
  /** The scripted Time_Source returned a value it had returned before. */
  timeRepeated: number;
  /** The scripted Time_Source moved by more than a day between two calls. */
  timeJumped: number;
  /** The scripted Time_Source returned a time before 1970 or a fraction of a millisecond. */
  unusualTime: number;
  /** All values of both Time_Sources were distinct, with two or more scripted values: the narrowest reading of the premise. */
  allValuesDistinct: number;
}

type WallClockSituation = keyof WallClockCoverage;

/** The summary of the Merge Ritual that completed during the step, if one did. */
function completedRitualOf(step: StepRecord): MergeRitualSummary | undefined {
  if ((step.kind === 'triggerMergeRitual' || step.kind === 'releaseRitual') && step.outcome.status === 'resolved') {
    return step.outcome.value;
  }
  return undefined;
}

/** Whether the step changed the edit metadata of a checkpoint in some replica. */
function changedCheckpointMetadata(step: StepRecord): boolean {
  return PEERS.some((peer) => {
    const before = step.before.peers[peer].checkpoints;
    return step.after.peers[peer].checkpoints.some((checkpoint, index) => {
      const previous = before[index];
      return (
        previous === undefined ||
        previous.deviceId !== checkpoint.deviceId ||
        previous.logicalClock !== checkpoint.logicalClock
      );
    });
  });
}

/** Whether the two snapshots list some replica's ledger entries in different orders. */
function ledgerOrdersDiffer(x: EngineSnapshot, y: EngineSnapshot): boolean {
  return PEERS.some((peer) => {
    const others = y.peers[peer].ledgerEntries;
    return x.peers[peer].ledgerEntries.some((entry, index) => entry.id !== others[index]?.id);
  });
}

/**
 * In one engine, how the timestamp of a checkpoint Conflict's winning edit compares with the losing
 * edit's: 1 later, -1 earlier, 0 equal; undefined if either edit is unknown.
 */
function winnerTimeOrder(origins: TimestampOrigins, record: ConflictResolutionRecord): number | undefined {
  const loser: DevicePeerId = record.winnerDevice === 'device-a' ? 'device-b' : 'device-a';
  const clockOf = (peer: DevicePeerId): number => (peer === 'device-a' ? record.clockA : record.clockB);
  const winnerTime = origins.editTime(record.entityId, record.winnerDevice, clockOf(record.winnerDevice));
  const loserTime = origins.editTime(record.entityId, loser, clockOf(loser));
  if (winnerTime === undefined || loserTime === undefined) return undefined;
  return Math.sign(winnerTime - loserTime);
}

/** Each value with the one after it. */
function consecutivePairs(values: readonly EpochMillis[]): (readonly [EpochMillis, EpochMillis])[] {
  return values.flatMap((value, index): (readonly [EpochMillis, EpochMillis])[] => {
    const next = values[index + 1];
    return next === undefined ? [] : [[value, next]];
  });
}

/** The situations a run's Time_Source values reached: how the scripted values moved, and whether all values were distinct. */
function timeSourceSituations(
  countingValues: readonly EpochMillis[],
  scriptedValues: readonly EpochMillis[],
): WallClockSituation[] {
  const situations: WallClockSituation[] = [];
  const moves = consecutivePairs(scriptedValues);
  if (moves.some(([value, next]) => next < value)) situations.push('timeRanBackwards');
  if (new Set(scriptedValues).size < scriptedValues.length) situations.push('timeRepeated');
  if (moves.some(([value, next]) => Math.abs(next - value) > ONE_DAY_MS)) situations.push('timeJumped');
  if (scriptedValues.some((value) => value < 0 || !Number.isInteger(value))) situations.push('unusualTime');
  const allValues = [...countingValues, ...scriptedValues];
  if (scriptedValues.length >= 2 && new Set(allValues).size === allValues.length) situations.push('allValuesDistinct');
  return situations;
}

/**
 * The model of Property 18's lockstep runs. After each command it checks that both engines
 * observed the same once timestamps are removed (untimedStep), and that every timestamp of each
 * engine comes from the Seed_Data or from the call that set it (TimestampOrigins). It also notes
 * the situations the run reached, for the coverage tally.
 */
class WallClockCheck implements StepObserver<StepPair> {
  readonly origins: readonly [TimestampOrigins, TimestampOrigins] = [
    new TimestampOrigins('counting engine'),
    new TimestampOrigins('scripted engine'),
  ];
  readonly reached = new Set<WallClockSituation>();
  #resetAccepted = false;

  onStep(steps: StepPair): void {
    const [countingStep, scriptedStep] = steps;
    const when = `after ${describeCommand(countingStep.command)}`;
    expect(untimedStep(scriptedStep), `both engines without timestamps ${when}`).toStrictEqual(
      untimedStep(countingStep),
    );
    const [countingOrigins, scriptedOrigins] = this.origins;
    countingOrigins.noteStep(countingStep);
    scriptedOrigins.noteStep(scriptedStep);
    countingOrigins.checkSnapshot(countingStep.after, when);
    scriptedOrigins.checkSnapshot(scriptedStep.after, when);
    this.#noteSituations(countingStep, scriptedStep);
  }

  #noteSituations(countingStep: StepRecord, scriptedStep: StepRecord): void {
    if (ledgerOrdersDiffer(countingStep.after, scriptedStep.after)) this.reached.add('ledgerOrderDiffered');
    if (countingStep.kind === 'resetSampleData' && countingStep.outcome.status === 'resolved') {
      this.#resetAccepted = true;
    } else if (this.#resetAccepted && countingStep.timeValues.length > 0) {
      this.reached.add('stampedAfterReset');
    }
    const summary = completedRitualOf(countingStep);
    if (summary === undefined) return;
    this.reached.add('ritualCompleted');
    if (changedCheckpointMetadata(countingStep)) this.reached.add('checkpointMetadataMerged');
    const [countingOrigins, scriptedOrigins] = this.origins;
    for (const record of summary.conflicts) {
      this.reached.add('conflicts');
      if (record.clockA === record.clockB) this.reached.add('tieBreaks');
      const ordersDisagree = winnerTimeOrder(countingOrigins, record) !== winnerTimeOrder(scriptedOrigins, record);
      if (record.entityType === 'patrol-checkpoint' && ordersDisagree) this.reached.add('conflictTimesDisagree');
    }
  }
}

test('Property 18: wall-clock time never influences clocks, ids, or merge outcomes', async () => {
  // Feature: revenant-foundation, Property 18: Wall-clock time never influences clocks, ids, or merge outcomes
  // **Validates: Requirements 24.6, 30.2, 30.3**
  const coverage: WallClockCoverage = {
    ritualCompleted: 0,
    conflicts: 0,
    tieBreaks: 0,
    conflictTimesDisagree: 0,
    checkpointMetadataMerged: 0,
    ledgerOrderDiffered: 0,
    stampedAfterReset: 0,
    timeRanBackwards: 0,
    timeRepeated: 0,
    timeJumped: 0,
    unusualTime: 0,
    allValuesDistinct: 0,
  };
  await fc.assert(
    fc.asyncProperty(
      oddCountingOptionsArb,
      timeScriptArb,
      engineCommandsArb<StepPair>(WALL_CLOCK_OPTIONS),
      async (options, script, sequence) => {
        // Two engines with the same configuration (Merge Ritual duration and wait mode), each with
        // its own Time_Source: the counting one runs forwards in odd numbers, and the scripted one
        // runs backwards, repeats, jumps, or counts forwards at another pace.
        const counting = createHarness(options);
        const scripted = new ScriptedClockHarness(counting, script);
        expect(scripted.engine).not.toBe(counting.engine);
        expect(scripted.config.now).not.toBe(counting.config.now);
        expect(scripted.config.mergeRitualDurationMs).toBe(counting.config.mergeRitualDurationMs);
        expect(scripted.delay.mode).toBe(counting.delay.mode);

        // Before any call, both hold the seed scene, whose timestamps all come from the Seed_Data.
        const check = new WallClockCheck();
        const [countingOrigins, scriptedOrigins] = check.origins;
        countingOrigins.checkSnapshot(counting.engine.getSnapshot(), 'before any call');
        scriptedOrigins.checkSnapshot(scripted.engine.getSnapshot(), 'before any call');

        // Both receive the same calls in the same order, with ritual waits released at the same
        // points. After every call (WallClockCheck):
        // - With every createdAt, updatedAt, and resolvedAt removed and each ledger list sorted by
        //   id, the snapshots are deep-equal, so Logical_Clocks (Requirement 24.6), ids
        //   (Requirement 30.3), routing, Pending_Op counts, Conflict records with their clocks,
        //   winners, winning values, and reasons, merged values, and checkpoint metadata other
        //   than updatedAt match. So do the call's edit target, its resolved value without
        //   timestamps or its rejection, the listener calls, and the number of Time_Source reads.
        // - In each engine, every timestamp that does not come from the Seed_Data is the value its
        //   own Time_Source returned for the call that set it (Requirement 30.2).
        // A ritual still waiting at the end is released in both, under the same checks.
        const runner = new WallClockRunner(counting, scripted);
        await fc.asyncModelRun(() => ({ model: check, real: runner }), sequence);
        await runner.finishRituals(check);

        // With no ritual left waiting, the engines still agree without timestamps, and both
        // requested the same ritual waits over the whole run.
        expect(untimedSnapshot(scripted.engine.getSnapshot()), 'snapshots without timestamps at the end').toStrictEqual(
          untimedSnapshot(counting.engine.getSnapshot()),
        );
        expect(scripted.delay.requested, 'ritual waits of the run').toStrictEqual(counting.delay.requested);

        // The premise held: no Time_Source value was a seed timestamp or a value of the other source.
        const countingValues = counting.now.values;
        const scriptedValues = scripted.now.values;
        const scriptedValueSet = new Set(scriptedValues);
        const sharedCountingValues = countingValues.filter(
          (value) => SEED_TIMESTAMPS.has(value) || scriptedValueSet.has(value),
        );
        expect(sharedCountingValues, 'counting values that are seed timestamps or scripted values').toStrictEqual([]);
        const seedScriptedValues = scriptedValues.filter((value) => SEED_TIMESTAMPS.has(value));
        expect(seedScriptedValues, 'scripted values that are seed timestamps').toStrictEqual([]);

        // Coverage tallies.
        for (const situation of timeSourceSituations(countingValues, scriptedValues)) check.reached.add(situation);
        for (const situation of check.reached) coverage[situation] += 1;
      },
    ),
    { numRuns: WALL_CLOCK_NUM_RUNS },
  );
  const tally = `runs reaching each situation, of ${WALL_CLOCK_NUM_RUNS}: ${JSON.stringify(coverage)}`;
  expect(Math.min(...Object.values(coverage)), tally).toBeGreaterThan(0);
});
