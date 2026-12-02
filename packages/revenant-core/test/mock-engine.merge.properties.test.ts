// Merge Ritual property tests (design C11, Merge Ritual, and Testing Strategy): Properties 11 to 15.
//
// The shared helpers for every merge property come first, in one labelled block, then one section
// per property. Tasks 10.16 to 10.19 append Properties 12 to 15 below the Property 11 section;
// some of them also import test/support/scenario.ts and test/support/oracle.ts. The first line of
// each property test is its `Feature: revenant-foundation, Property N` tag.
//
// Nothing here waits on a real timer: the harness injects a manually released Merge Ritual wait,
// so a ritual stays resurrecting until the test releases its wait (design Testing Strategy, "No
// real timers"). That is exactly what Property 11 needs, because it inspects the engine during the
// resurrecting phase, between the trigger and the merge.

import fc from 'fast-check';
import { expect, test } from 'vitest';

import type {
  ConflictResolutionRecord,
  DevicePeerId,
  EngineErrorCode,
  EngineSnapshot,
  LedgerEntry,
  LedgerMetaPatch,
  MergePolicy,
  MergeRitualSummary,
  PatrolCheckpoint,
  PeerSnapshot,
  RevenantEngine,
  SyncedEntityType,
} from '../src/index';
import { MERGE_POLICY_DECLARATION, RevenantEngineError } from '../src/index';
import type {
  AppendLedgerEntryCommand,
  CommandSequenceOptions,
  EditLedgerMetaCommand,
  EngineCommand,
  MutationCommand,
  ReleaseRitualCommand,
  ResetSampleDataCommand,
  TriggerMergeRitualCommand,
} from './support/arbitraries';
import {
  appendLedgerEntryCommandArb,
  commandSequenceArb,
  describeCommand,
  engineCommandsArb,
  ledgerMetaPatchArb,
  mutationCommandArb,
  peerArb,
} from './support/arbitraries';
import type { Harness, StepRecord } from './support/harness';
import { createHarness, isInSync, resolveTarget, settle } from './support/harness';
import type { CheckpointMetadata, RitualExpectation, ScenarioExpectation } from './support/oracle';
import { expectScenario, replicaView } from './support/oracle';
import type {
  PartitionScenario,
  PartitionWindow,
  RecordedAppend,
  RecordedCheckpointUpdate,
  RecordedMutation,
  RecordedRitual,
  ScenarioRecording,
} from './support/scenario';
import { partitionScenarioArb, runScenario } from './support/scenario';

// ---------------------------------------------------------------------------
// Shared helpers for the merge properties (Properties 11 to 15)
// ---------------------------------------------------------------------------

/** Both Peers in the engine's fixed order. */
const PEERS: readonly DevicePeerId[] = ['device-a', 'device-b'];

type ByPeer<T> = Record<DevicePeerId, T>;

function otherPeer(peer: DevicePeerId): DevicePeerId {
  return peer === 'device-a' ? 'device-b' : 'device-a';
}

/** The Pending_Op count of each Peer in a snapshot. */
function pendingByPeer(snapshot: EngineSnapshot): ByPeer<number> {
  return {
    'device-a': snapshot.peers['device-a'].pendingOpsCount,
    'device-b': snapshot.peers['device-b'].pendingOpsCount,
  };
}

/**
 * A prelude that drives the engine into a varied reachable state: up to 20 commands of every kind,
 * including whole sever/edit/restore/merge outages, so some runs reach the trigger with Pending_Ops
 * already waiting from an earlier partition. `reachAliveState` then makes both Peers alive again.
 */
const preludeArb: fc.Arbitrary<EngineCommand[]> = commandSequenceArb({ maxLength: 20, outageWeight: 2 });

/**
 * Runs the prelude, finishes any Merge Ritual it left in progress, and restores every undead Peer,
 * so the engine ends both Peers `alive` with no ritual running. Pending_Ops from the prelude may
 * remain; that is a legitimate reachable state for Property 11's precondition.
 */
async function reachAliveState(harness: Harness, commands: readonly EngineCommand[]): Promise<void> {
  await harness.runAll(commands);
  await harness.finishRituals();
  for (const peer of PEERS) {
    if (harness.engine.getSnapshot().peers[peer].soulState === 'undead') {
      await harness.engine.restoreSignal(peer);
    }
  }
}

/**
 * Applies one well-formed Mutation straight to the engine (not through harness.run, so the test
 * keeps full control during the resurrecting phase). Index targets resolve against the acting
 * Peer's current replica. Returns the new entry's id for an append, or undefined otherwise.
 */
async function applyMutation(engine: RevenantEngine, command: MutationCommand): Promise<string | undefined> {
  const snapshot = engine.getSnapshot();
  if (command.kind === 'appendLedgerEntry') {
    const entry = await engine.appendLedgerEntry(command.peer, command.input);
    return entry.id;
  }
  if (command.kind === 'editLedgerMeta') {
    const id = resolveTarget(snapshot, command.peer, 'ledger-entry', command.target) as string;
    await engine.editLedgerMeta(command.peer, id, command.patch);
    return undefined;
  }
  const id = resolveTarget(snapshot, command.peer, 'patrol-checkpoint', command.target) as string;
  await engine.updateCheckpoint(command.peer, id, command.patch);
  return undefined;
}

/** A signal or reset command that must be rejected while a Merge Ritual is in progress. */
type BlockedOp =
  | { readonly kind: 'severSignal'; readonly peer: DevicePeerId }
  | { readonly kind: 'restoreSignal'; readonly peer: DevicePeerId }
  | { readonly kind: 'resetSampleData' };

function runBlocked(engine: RevenantEngine, op: BlockedOp): Promise<void> {
  if (op.kind === 'severSignal') return engine.severSignal(op.peer);
  if (op.kind === 'restoreSignal') return engine.restoreSignal(op.peer);
  return engine.resetSampleData();
}

/** Awaits a call expected to reject with a RevenantEngineError of the given code. */
async function expectRejectedWith(promise: Promise<unknown>, code: EngineErrorCode): Promise<void> {
  let rejection: unknown;
  let rejected = false;
  try {
    await promise;
  } catch (error) {
    rejected = true;
    rejection = error;
  }
  expect(rejected, `expected a ${code} rejection, but the call resolved`).toBe(true);
  expect(rejection).toBeInstanceOf(RevenantEngineError);
  expect((rejection as RevenantEngineError).code).toBe(code);
}

/** Both replicas hold deep-equal ledger and checkpoint lists (a converged snapshot). */
function expectReplicasConverged(snapshot: EngineSnapshot): void {
  expect(snapshot.peers['device-b'].ledgerEntries).toStrictEqual(snapshot.peers['device-a'].ledgerEntries);
  expect(snapshot.peers['device-b'].checkpoints).toStrictEqual(snapshot.peers['device-a'].checkpoints);
}

// ---------------------------------------------------------------------------
// Property 11: The Merge Ritual has a resurrecting phase that absorbs new work
// ---------------------------------------------------------------------------

/** One action taken during the resurrecting phase: a Mutation (absorbed) or a blocked command (rejected). */
type PhaseAction =
  | { readonly kind: 'mutation'; readonly command: MutationCommand }
  | { readonly kind: 'blocked'; readonly op: BlockedOp };

const blockedOpArb: fc.Arbitrary<BlockedOp> = fc.oneof(
  peerArb.map((peer): BlockedOp => ({ kind: 'severSignal', peer })),
  peerArb.map((peer): BlockedOp => ({ kind: 'restoreSignal', peer })),
  fc.constant<BlockedOp>({ kind: 'resetSampleData' }),
);

/** Phase actions: mostly Mutations (appends biased up so clause 4 inspects real entries), some blocked. */
const phaseActionArb: fc.Arbitrary<PhaseAction> = fc.oneof(
  {
    weight: 4,
    arbitrary: fc
      .oneof({ weight: 3, arbitrary: mutationCommandArb }, { weight: 2, arbitrary: appendLedgerEntryCommandArb })
      .map((command): PhaseAction => ({ kind: 'mutation', command })),
  },
  { weight: 1, arbitrary: blockedOpArb.map((op): PhaseAction => ({ kind: 'blocked', op })) },
);

const phaseActionsArb: fc.Arbitrary<readonly PhaseAction[]> = fc.array(phaseActionArb, { maxLength: 4 });

test('Property 11: the Merge Ritual has a resurrecting phase that absorbs new work', async () => {
  // Feature: revenant-foundation, Property 11: The Merge Ritual has a resurrecting phase that absorbs new work
  // **Validates: Requirements 28.1, 28.2, 28.10, 28.11**
  const coverage = {
    pendingBeforeTrigger: 0,
    workAbsorbed: 0,
    appendsAbsorbed: 0,
    bothPeersAbsorbed: 0,
    rejectedSignalDuringRitual: 0,
    concurrentTriggers: 0,
    conflicts: 0,
  };

  await fc.assert(
    fc.asyncProperty(
      preludeArb,
      phaseActionsArb,
      fc.integer({ min: 1, max: 3 }),
      async (prelude, phaseActions, extraTriggers) => {
        const harness = createHarness();
        const { engine, delay, now, listener } = harness;
        await reachAliveState(harness, prelude);

        const before = engine.getSnapshot();
        // Precondition: both Peers alive and no ritual in progress.
        expect(before.mergeRitualInProgress).toBe(false);
        for (const peer of PEERS) expect(before.peers[peer].soulState).toBe('alive');

        const pendingBeforeTrigger = pendingByPeer(before);
        if (pendingBeforeTrigger['device-a'] + pendingBeforeTrigger['device-b'] > 0) {
          coverage.pendingBeforeTrigger += 1;
        }

        // --- Clause 1 (Requirements 28.1, 28.2): the trigger publishes a resurrecting snapshot,
        // and that snapshot still shows every Peer's pre-trigger data and Pending_Op count, which
        // proves subscribers were notified before any Pending_Op was delivered.
        const notifyBeforeTrigger = listener.count;
        const nowCallsBeforeTrigger = now.calls;
        const first = engine.triggerMergeRitual();
        const during = engine.getSnapshot();

        expect(during).not.toBe(before);
        expect(during.mergeRitualInProgress).toBe(true);
        expect(delay.pendingWaits()).toBe(1); // awaiting its wait; the merge has not run
        expect(now.calls).toBe(nowCallsBeforeTrigger); // completion Time_Source read not made yet
        expect(listener.count - notifyBeforeTrigger).toBe(1); // exactly one publication: resurrecting
        const seenAfterTrigger = listener.seen;
        expect(seenAfterTrigger[seenAfterTrigger.length - 1]).toBe(during);
        for (const peer of PEERS) {
          const was = before.peers[peer];
          const nowState = during.peers[peer];
          expect(nowState.soulState).toBe('resurrecting');
          expect(nowState.ledgerEntries).toStrictEqual(was.ledgerEntries);
          expect(nowState.checkpoints).toStrictEqual(was.checkpoints);
          expect(nowState.pendingOpsCount).toBe(was.pendingOpsCount);
          expect(nowState.logicalClock).toBe(was.logicalClock);
        }

        // --- Clause 2 (Requirements 28.2, 28.11): each Mutation accepted during the phase adds one
        // Pending_Op to the acting Peer; a signal or reset command is rejected and changes nothing.
        const appendedDuringPhase: string[] = [];
        const duringCountByPeer: ByPeer<number> = { 'device-a': 0, 'device-b': 0 };
        let rejectedSignalHere = false;

        for (const action of phaseActions) {
          if (action.kind === 'mutation') {
            const actor = action.command.peer;
            const other = otherPeer(actor);
            const snapBefore = engine.getSnapshot();
            const notifyBefore = listener.count;

            const appendedId = await applyMutation(engine, action.command);
            const snapAfter = engine.getSnapshot();

            expect(snapAfter.peers[actor].pendingOpsCount).toBe(snapBefore.peers[actor].pendingOpsCount + 1);
            expect(snapAfter.peers[other].pendingOpsCount).toBe(snapBefore.peers[other].pendingOpsCount);
            expect(snapAfter.peers[actor].logicalClock).toBe(snapBefore.peers[actor].logicalClock + 1);
            expect(snapAfter.mergeRitualInProgress).toBe(true);
            for (const peer of PEERS) expect(snapAfter.peers[peer].soulState).toBe('resurrecting');
            expect(listener.count - notifyBefore).toBe(1);

            duringCountByPeer[actor] += 1;
            if (appendedId !== undefined) appendedDuringPhase.push(appendedId);
          } else {
            const snapBefore = engine.getSnapshot();
            const notifyBefore = listener.count;

            await expectRejectedWith(runBlocked(engine, action.op), 'MERGE_RITUAL_IN_PROGRESS');

            expect(engine.getSnapshot()).toBe(snapBefore); // no publication, same reference
            expect(listener.count).toBe(notifyBefore);
            rejectedSignalHere = true;
          }
        }

        const absorbedTotal = duringCountByPeer['device-a'] + duringCountByPeer['device-b'];
        if (absorbedTotal > 0) coverage.workAbsorbed += 1;
        if (appendedDuringPhase.length > 0) coverage.appendsAbsorbed += 1;
        if (duringCountByPeer['device-a'] > 0 && duringCountByPeer['device-b'] > 0) coverage.bothPeersAbsorbed += 1;
        if (rejectedSignalHere) coverage.rejectedSignalDuringRitual += 1;

        // --- Clause 3 (Requirement 28.10): concurrent triggers return the identical ritual Promise
        // and start no second merge (no publication, no Time_Source read, no new wait).
        const snapBeforeExtra = engine.getSnapshot();
        const notifyBeforeExtra = listener.count;
        const nowCallsBeforeExtra = now.calls;
        const requestedBeforeExtra = delay.requested.length;
        const extra: Promise<MergeRitualSummary>[] = [];
        for (let i = 0; i < extraTriggers; i += 1) {
          const again = engine.triggerMergeRitual();
          expect(again).toBe(first);
          extra.push(again);
        }
        expect(engine.getSnapshot()).toBe(snapBeforeExtra);
        expect(listener.count).toBe(notifyBeforeExtra);
        expect(now.calls).toBe(nowCallsBeforeExtra);
        expect(delay.requested.length).toBe(requestedBeforeExtra);
        expect(delay.pendingWaits()).toBe(1);
        coverage.concurrentTriggers += 1;

        // --- Clause 4 (Requirement 28.11): completing the ritual delivers the absorbed work. The
        // summary counts each Peer's Pending_Ops just before completion, which includes the phase
        // Mutations, and the appended entries appear in both replicas.
        const preCompletion = engine.getSnapshot();
        const pendingBeforeCompletion = pendingByPeer(preCompletion);
        const auditBeforeCompletion = engine.getConflictAuditLog().length;
        const notifyBeforeCompletion = listener.count;
        const nowCallsBeforeCompletion = now.calls;

        delay.releaseNext();
        await settle();

        const summary = await first;
        for (const again of extra) expect(await again).toBe(summary); // same summary object (28.10)

        // Exactly one merge ran: one completion publication and one Time_Source read.
        expect(now.calls - nowCallsBeforeCompletion).toBe(1);
        expect(listener.count - notifyBeforeCompletion).toBe(1);

        for (const peer of PEERS) {
          expect(summary.mergedOpsCount[peer]).toBe(pendingBeforeCompletion[peer]);
          expect(summary.mergedOpsCount[peer]).toBe(pendingBeforeTrigger[peer] + duringCountByPeer[peer]);
        }
        expect(engine.getConflictAuditLog().length - auditBeforeCompletion).toBe(summary.conflicts.length);

        const done = engine.getSnapshot();
        expect(done.mergeRitualInProgress).toBe(false);
        for (const peer of PEERS) {
          expect(done.peers[peer].soulState).toBe('alive');
          expect(done.peers[peer].pendingOpsCount).toBe(0);
        }
        expectReplicasConverged(done);
        for (const id of appendedDuringPhase) {
          for (const peer of PEERS) {
            const present = done.peers[peer].ledgerEntries.some((entry) => entry.id === id);
            expect(present, `entry ${id} absorbed during the ritual is present in ${peer}`).toBe(true);
          }
        }
        if (summary.conflicts.length > 0) coverage.conflicts += 1;
      },
    ),
    { numRuns: 200 },
  );

  // The interesting branches were all exercised across the run set.
  const report = `Property 11 coverage: ${JSON.stringify(coverage)}`;
  expect(coverage.workAbsorbed, report).toBeGreaterThan(0);
  expect(coverage.appendsAbsorbed, report).toBeGreaterThan(0);
  expect(coverage.rejectedSignalDuringRitual, report).toBeGreaterThan(0);
  expect(coverage.concurrentTriggers, report).toBeGreaterThan(0);
  expect(coverage.pendingBeforeTrigger, report).toBeGreaterThan(0);
  expect(coverage.bothPeersAbsorbed, report).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 12: A completed Merge Ritual converges both replicas
// ---------------------------------------------------------------------------
//
// Each run checks every Merge Ritual it completes, from three sources on one harness:
//   1. the prelude, which reaches an arbitrary state (rejected calls, resets, failed rituals, and
//      whole outages included) and ends with both Peers alive, sometimes with Pending_Ops waiting;
//   2. one ritual triggered from that state, which accepts Mutations while resurrecting, so the
//      clocks and replicas just before completion differ from those at the trigger;
//   3. a partition scenario of 1 to 3 windows (test/support/scenario.ts) from the In_Sync state that
//      ritual leaves: one or both Peers severed, paired edits of the same fields, and Mutations
//      during each ritual.
// A ritual completes when its release step resolves with a summary. That step's `before` snapshot is
// the state just before completion, and its `after` snapshot the state just after.

const TRIGGER_MERGE_RITUAL: TriggerMergeRitualCommand = Object.freeze({ kind: 'triggerMergeRitual' });
const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });

/**
 * Mutations accepted while the triggered ritual is resurrecting. Appends are weighted up so that the
 * ledger union often grows in both directions.
 */
const resurrectingMutationsArb: fc.Arbitrary<readonly MutationCommand[]> = fc.array(
  fc.oneof({ weight: 3, arbitrary: mutationCommandArb }, { weight: 2, arbitrary: appendLedgerEntryCommandArb }),
  { maxLength: 4 },
);

/** A release step that completed a Merge Ritual, and the summary the ritual resolved with. */
interface CompletedRitual {
  readonly step: StepRecord;
  readonly summary: MergeRitualSummary;
}

/**
 * The steps that completed a Merge Ritual: release steps that resolved with a summary. A ritual
 * whose wait fails ends with a failRitual step and merges nothing, so it is not among them.
 */
function completedRituals(steps: readonly StepRecord[]): CompletedRitual[] {
  const rituals: CompletedRitual[] = [];
  for (const step of steps) {
    if (step.kind === 'releaseRitual' && step.outcome.status === 'resolved') {
      rituals.push({ step, summary: step.outcome.value });
    }
  }
  return rituals;
}

/** Ids of the ledger entries in `peer`'s replica that the other replica lacks. */
function idsOnlyIn(snapshot: EngineSnapshot, peer: DevicePeerId): string[] {
  const otherIds = new Set(snapshot.peers[otherPeer(peer)].ledgerEntries.map((entry) => entry.id));
  return snapshot.peers[peer].ledgerEntries.filter((entry) => !otherIds.has(entry.id)).map((entry) => entry.id);
}

/**
 * Every clause of Property 12 for one completed Merge Ritual. `before` is getSnapshot() just before
 * completion (the ritual in progress, the queues still full); `after` is getSnapshot() just after.
 */
function expectRitualConverged(before: EngineSnapshot, after: EngineSnapshot, label: string): void {
  // The step ended a ritual in progress, so `before` is the state the merge started from.
  expect(before.mergeRitualInProgress, `${label}: a ritual was in progress before completion`).toBe(true);

  // Requirement 28.3: the ritual is over and both Peers are alive again.
  expect(after.mergeRitualInProgress, `${label}: mergeRitualInProgress after completion`).toBe(false);
  for (const peer of PEERS) {
    expect(after.peers[peer].soulState, `${label}: ${peer} soul state`).toBe('alive');
  }

  // Requirements 27.6 and 28.3: both Pending_Op queues are empty.
  for (const peer of PEERS) {
    expect(after.peers[peer].pendingOpsCount, `${label}: ${peer} Pending_Op count`).toBe(0);
  }

  // Requirement 24.3: both Logical_Clocks equal the greater of the two just before completion.
  const greaterClock = Math.max(before.peers['device-a'].logicalClock, before.peers['device-b'].logicalClock);
  for (const peer of PEERS) {
    expect(after.peers[peer].logicalClock, `${label}: ${peer} Logical_Clock`).toBe(greaterClock);
  }

  // Requirement 28.4: deep-equal ledger lists and deep-equal checkpoint lists.
  expectReplicasConverged(after);

  // Requirement 28.5: every ledger id present in either replica before completion is present
  // exactly once in each replica, with its amount and type unchanged. There is one row per
  // pre-completion copy, so an id that both replicas held is compared with both copies.
  const heldBefore = PEERS.flatMap((holder) =>
    before.peers[holder].ledgerEntries.map(({ id, amount, type }) => ({ holder, id, amount, type })),
  );
  for (const peer of PEERS) {
    const entries = after.peers[peer].ledgerEntries;
    const heldAfter = heldBefore.map(({ holder, id }) => {
      const copies = entries.filter((entry) => entry.id === id);
      return { holder, id, amount: copies[0]?.amount, type: copies[0]?.type, copies: copies.length };
    });
    expect(heldAfter, `${label}: the ${peer} replica holds each pre-completion ledger id once`).toStrictEqual(
      heldBefore.map((row) => ({ ...row, copies: 1 })),
    );
  }
}

test('Property 12: a completed Merge Ritual converges both replicas', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 12: A completed Merge Ritual converges both replicas
  // **Validates: Requirements 24.3, 27.6, 28.3, 28.4, 28.5**
  const coverage = {
    rituals: 0,
    preludeRituals: 0,
    pendingLeftByPrelude: 0,
    absorbedWhileResurrecting: 0,
    appendsOnBothPeers: 0,
    clocksDiffered: 0,
    conflicts: 0,
    emptyRituals: 0,
    onePeerSeveredWindows: 0,
  };

  await fc.assert(
    fc.asyncProperty(
      preludeArb,
      resurrectingMutationsArb,
      partitionScenarioArb(),
      async (prelude, resurrecting, scenario) => {
        const harness = createHarness();
        const { engine } = harness;

        // Checks each Merge Ritual completed since the previous call, in completion order, and
        // returns how many there were.
        let stepsChecked = 0;
        const checkNewRituals = (source: string): number => {
          const steps = harness.steps;
          const rituals = completedRituals(steps.slice(stepsChecked));
          stepsChecked = steps.length;
          for (const { step, summary } of rituals) {
            const { before, after } = step;
            expectRitualConverged(before, after, `${source} ritual completed at step ${step.index}`);
            coverage.rituals += 1;
            if (idsOnlyIn(before, 'device-a').length > 0 && idsOnlyIn(before, 'device-b').length > 0) {
              coverage.appendsOnBothPeers += 1;
            }
            if (before.peers['device-a'].logicalClock !== before.peers['device-b'].logicalClock) {
              coverage.clocksDiffered += 1;
            }
            if (summary.conflicts.length > 0) coverage.conflicts += 1;
            if (PEERS.every((peer) => before.peers[peer].pendingOpsCount === 0)) coverage.emptyRituals += 1;
          }
          return rituals.length;
        };

        // 1. A reachable state with both Peers alive. The rituals the prelude completed on the way
        // (its own releases and the drain in reachAliveState) are checked too.
        await reachAliveState(harness, prelude);
        coverage.preludeRituals += checkNewRituals('prelude');

        const atTrigger = engine.getSnapshot();
        expect(atTrigger.mergeRitualInProgress).toBe(false);
        for (const peer of PEERS) expect(atTrigger.peers[peer].soulState).toBe('alive');
        if (PEERS.some((peer) => atTrigger.peers[peer].pendingOpsCount > 0)) coverage.pendingLeftByPrelude += 1;

        // 2. A ritual triggered from that state, with Mutations accepted while it is resurrecting.
        const trigger = await harness.run(TRIGGER_MERGE_RITUAL);
        expect(trigger.outcome.status, 'the trigger starts a Merge Ritual').toBe('pending');
        for (const command of resurrecting) {
          const step = await harness.run(command);
          expect(step.outcome.status, 'a Mutation while resurrecting is accepted').toBe('resolved');
        }
        await harness.run(RELEASE_RITUAL);
        expect(checkNewRituals('triggered'), 'the release completes the triggered ritual').toBe(1);
        // Requirement 27.6 through the synchronous read too, while the engine is at the completed state.
        for (const peer of PEERS) expect(engine.getPendingOpsCount(peer), `getPendingOpsCount(${peer})`).toBe(0);
        if (resurrecting.length > 0) coverage.absorbedWhileResurrecting += 1;

        // 3. A partition scenario from the In_Sync state that ritual left. Each window ends with a
        // completed ritual, and the last one leaves the engine at its completed state.
        const recording = await runScenario(scenario, harness);
        expect(checkNewRituals('scenario'), 'one completed ritual per scenario window').toBe(scenario.windows.length);
        for (const peer of PEERS) expect(engine.getPendingOpsCount(peer), `getPendingOpsCount(${peer})`).toBe(0);
        for (const ritual of recording.rituals) {
          const window = scenario.windows[ritual.window];
          if (window?.severed.length === 1) coverage.onePeerSeveredWindows += 1;
          if ((window?.duringRitual.length ?? 0) > 0) coverage.absorbedWhileResurrecting += 1;
        }
      },
    ),
    { numRuns: 200 },
  );

  // Each clause met cases where it is not trivially true, across the run set.
  const report = `Property 12 coverage: ${JSON.stringify(coverage)}`;
  await annotate(report);
  expect(coverage.preludeRituals, report).toBeGreaterThan(0);
  expect(coverage.pendingLeftByPrelude, report).toBeGreaterThan(0);
  expect(coverage.absorbedWhileResurrecting, report).toBeGreaterThan(0);
  expect(coverage.appendsOnBothPeers, report).toBeGreaterThan(0);
  expect(coverage.clocksDiffered, report).toBeGreaterThan(0);
  expect(coverage.conflicts, report).toBeGreaterThan(0);
  expect(coverage.emptyRituals, report).toBeGreaterThan(0);
  expect(coverage.onePeerSeveredWindows, report).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 13: Conflict records exist exactly for concurrent edits with different values
// ---------------------------------------------------------------------------
//
// Each run brings the engine to an In_Sync state through the prelude (one more ritual delivers
// whatever the prelude left queued), so the Conflict_Audit_Log often holds records before the
// scenario starts. It then runs a partition scenario of 1 to 3 windows (test/support/scenario.ts)
// and asks the scenario oracle (test/support/oracle.ts) what each completed ritual must create. The
// oracle replays the recorded calls with the rule "last edit per Peer per field; higher clock wins;
// equal clocks pick device-b" and imports no engine code. For every field a Pending_Op set, it
// states whether the field is a Conflict, a one-sided edit, or concurrent edits with equal values,
// and it builds the full record of each Conflict. The engine's records are compared with the
// oracle's, and the rules a record must follow are also checked on the records themselves, so a
// mistake shared by the engine and the oracle would still fail.

/** Entity types in registry order: the first key of canonical record order. */
const ENTITY_TYPE_ORDER: readonly SyncedEntityType[] = ['ledger-entry', 'patrol-checkpoint'];

/** The editable fields of each entity type in guard-map order: the last key of canonical record order. */
const EDITABLE_FIELD_ORDER: Readonly<Record<SyncedEntityType, readonly string[]>> = {
  'ledger-entry': ['voided', 'noteOverride'],
  'patrol-checkpoint': ['status', 'note'],
};

/** What names one editable field of one entity: a conflict record, or a field of the oracle. */
interface FieldRef {
  readonly entityType: SyncedEntityType;
  readonly entityId: string;
  readonly field: string;
}

/** One string per (entity type, entity id, field). */
function fieldKeyOf(ref: FieldRef): string {
  return `${ref.entityType} ${ref.entityId} ${ref.field}`;
}

/** One string per Mutation of a scenario: each Mutation stamps its Peer's Logical_Clock with a new value. */
function stampKeyOf(peer: DevicePeerId, clock: number): string {
  return `${peer} @${clock}`;
}

function compareCodeUnits(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

/**
 * Negative when record x comes before record y in canonical order: entity type in registry order,
 * entity id by UTF-16 code units, then field in guard-map order (design C11, completeRitual step 3).
 */
function compareRecordPosition(x: ConflictResolutionRecord, y: ConflictResolutionRecord): number {
  return (
    ENTITY_TYPE_ORDER.indexOf(x.entityType) - ENTITY_TYPE_ORDER.indexOf(y.entityType) ||
    compareCodeUnits(x.entityId, y.entityId) ||
    EDITABLE_FIELD_ORDER[x.entityType].indexOf(x.field) - EDITABLE_FIELD_ORDER[y.entityType].indexOf(y.field)
  );
}

/** The policy the Merge_Policy_Declaration assigns a field, read through a string-keyed view of its entity type's fields. */
function declaredPolicyOf(ref: FieldRef): MergePolicy | undefined {
  const fields: Readonly<Record<string, MergePolicy>> = MERGE_POLICY_DECLARATION[ref.entityType].fields;
  return fields[ref.field];
}

/** The editable fields a Mutation's patch sets, keyed by fieldKeyOf, with their values. An append sets none. */
function fieldWritesOf(mutation: RecordedMutation): readonly { readonly key: string; readonly value: unknown }[] {
  if (mutation.kind === 'appendLedgerEntry') return [];
  const entityType: SyncedEntityType = mutation.kind === 'editLedgerMeta' ? 'ledger-entry' : 'patrol-checkpoint';
  const entityId = mutation.kind === 'editLedgerMeta' ? mutation.entryId : mutation.postId;
  const patch: Readonly<Record<string, unknown>> = mutation.command.patch;
  return EDITABLE_FIELD_ORDER[entityType].flatMap((field) => {
    const value = patch[field];
    return value === undefined ? [] : [{ key: fieldKeyOf({ entityType, entityId, field }), value }];
  });
}

/**
 * Runs the prelude and leaves the engine In_Sync: both Peers alive (reachAliveState) and, when the
 * prelude left Pending_Ops, one more completed ritual that delivers them. This is setup; the oracle
 * replays only the scenario that follows.
 */
async function reachInSyncState(harness: Harness, prelude: readonly EngineCommand[]): Promise<void> {
  await reachAliveState(harness, prelude);
  if (isInSync(harness.engine.getSnapshot())) return;
  await harness.run(TRIGGER_MERGE_RITUAL);
  await harness.run(RELEASE_RITUAL);
}

/**
 * The Mutations one completed ritual delivers by the runtime model (the oracle's routing), keyed by
 * stampKeyOf. Mutations delivered live, while In_Sync, and the Pending_Ops of other rituals are not
 * among them.
 */
function pendingOpsOf(
  recording: ScenarioRecording,
  expected: ScenarioExpectation,
  ordinal: number,
): ReadonlyMap<string, RecordedMutation> {
  const ops = new Map<string, RecordedMutation>();
  recording.mutations.forEach((mutation, position) => {
    if (expected.mutations[position]?.ritual === ordinal) ops.set(stampKeyOf(mutation.peer, mutation.clock), mutation);
  });
  return ops;
}

/**
 * Every clause of Property 13 for one completed ritual of a partition scenario. `pendingOps` holds
 * the Mutations the ritual delivers (pendingOpsOf); `expectedLog` is the oracle's Conflict_Audit_Log
 * once the ritual has completed.
 */
function expectRitualRecords(
  ritual: RecordedRitual,
  expectation: RitualExpectation,
  pendingOps: ReadonlyMap<string, RecordedMutation>,
  expectedLog: readonly ConflictResolutionRecord[],
  label: string,
): void {
  const { summary, before, after } = ritual;
  const records = summary.conflicts;
  const logBefore = before.conflictAuditLog;
  expect(before.mergeRitualInProgress, `${label}: the ritual was in progress just before completion`).toBe(true);

  // Requirement 28.7: mergedOpsCount equals each Peer's Pending_Op count just before completion,
  // which is the number of its Mutations the runtime model queued for this ritual.
  for (const peer of PEERS) {
    expect(summary.mergedOpsCount[peer], `${label}: mergedOpsCount of ${peer} is its Pending_Op count`).toBe(
      before.peers[peer].pendingOpsCount,
    );
    expect(summary.mergedOpsCount[peer], `${label}: mergedOpsCount of ${peer} is its queued Mutations`).toBe(
      expectation.mergedOpsCount[peer],
    );
  }

  // Requirements 28.7 and 29.3: the records the ritual created, appended to the Conflict_Audit_Log
  // after the earlier ones, are the records its summary lists.
  expect(after.conflictAuditLog.slice(0, logBefore.length), `${label}: the log keeps its earlier records`).toStrictEqual(
    logBefore,
  );
  expect(
    after.conflictAuditLog.slice(logBefore.length),
    `${label}: the records the ritual created are the summary's`,
  ).toStrictEqual(records);
  expect(after.conflictAuditLog, `${label}: the log equals the oracle's after this ritual`).toStrictEqual(expectedLog);

  // Requirements 29.3, 29.7, and 29.8: exactly one record per field whose last device-a and last
  // device-b Pending_Op edits differ; none for a one-sided field or a field both Peers set to the
  // same value; and none for a field no Pending_Op set.
  const recordsPerField = new Map<string, number>();
  for (const record of records) {
    recordsPerField.set(fieldKeyOf(record), (recordsPerField.get(fieldKeyOf(record)) ?? 0) + 1);
  }
  for (const field of expectation.fields) {
    expect(
      recordsPerField.get(fieldKeyOf(field)) ?? 0,
      `${label}: records for ${fieldKeyOf(field)}, a ${field.outcome} field`,
    ).toBe(field.outcome === 'conflict' ? 1 : 0);
  }
  const conflictFields = new Set(expectation.fields.filter((field) => field.outcome === 'conflict').map(fieldKeyOf));
  for (const record of records) {
    expect(
      conflictFields.has(fieldKeyOf(record)),
      `${label}: ${record.id} names ${fieldKeyOf(record)}, which both Peers' Pending_Ops set to different values`,
    ).toBe(true);
  }

  records.forEach((record, position) => {
    const where = `${label}: ${record.id} (${fieldKeyOf(record)})`;

    // Canonical order, and ids that continue the log: conflict-<n>, n the 1-based log position.
    expect(record.id, `${label}: id of the ritual's record ${position + 1}`).toBe(
      `conflict-${logBefore.length + position + 1}`,
    );
    const previous = records[position - 1];
    if (previous !== undefined) {
      expect(compareRecordPosition(previous, record), `${where}: follows ${previous.id} in canonical order`).toBeLessThan(0);
    }

    // Requirements 29.3 and 29.9: both edits of the record are Pending_Ops this ritual delivered,
    // and each wrote its record value into the field. An edit delivered while In_Sync never appears.
    const edits = [
      ['device-a', record.clockA, record.valueA],
      ['device-b', record.clockB, record.valueB],
    ] as const;
    for (const [peer, clock, value] of edits) {
      const op = pendingOps.get(stampKeyOf(peer, clock));
      expect(op, `${where}: the ${peer} edit at clock ${clock} is a Pending_Op of this ritual`).toBeDefined();
      const write = op === undefined ? undefined : fieldWritesOf(op).find(({ key }) => key === fieldKeyOf(record));
      expect(write?.value, `${where}: that ${peer} Pending_Op set ${record.field} to the record's value`).toBe(value);
    }
    expect(record.valueA, `${where}: the two edits carry different values`).not.toBe(record.valueB);

    // Requirements 29.1 and 29.2: the higher clock wins and equal clocks pick device-b; the reason
    // mentions the tie-break exactly when the clocks are equal.
    const winner: DevicePeerId = record.clockA > record.clockB ? 'device-a' : 'device-b';
    expect(record.winnerDevice, `${where}: winner for clocks ${record.clockA} and ${record.clockB}`).toBe(winner);
    expect(record.winningValue, `${where}: winningValue is the ${winner} value`).toBe(
      winner === 'device-a' ? record.valueA : record.valueB,
    );
    expect(record.reason.includes('tie-break'), `${where}: "tie-break" in the reason exactly on equal clocks`).toBe(
      record.clockA === record.clockB,
    );

    // Requirement 29.11: records exist only for fields the declaration assigns lww-logical-clock-audit.
    expect(declaredPolicyOf(record), `${where}: the declared policy of ${record.entityType}.${record.field}`).toBe(
      'lww-logical-clock-audit',
    );
    expect(record.policy, `${where}: policy`).toBe('lww-logical-clock-audit');
  });

  // All of it against the oracle: the records in order with all 13 fields (valueA, clockA, valueB,
  // clockB, winnerDevice, winningValue, reason, resolvedAt, ...), and a summary holding nothing else.
  expect(records, `${label}: the records equal the scenario oracle's`).toStrictEqual(expectation.records);
  expect(summary, `${label}: the summary`).toStrictEqual({
    mergedOpsCount: expectation.mergedOpsCount,
    conflicts: expectation.records,
  });
}

/** Requirement 28.7: the triggerMergeRitual() call of each window resolves with the summary of that window's ritual. */
async function expectTriggersResolveWithSummaries(recording: ScenarioRecording): Promise<void> {
  for (const recorded of recording.steps) {
    if (recorded.kind !== 'triggerMergeRitual') continue;
    const label = `window ${recorded.window + 1}`;
    const { step } = recorded;
    if (step.kind !== 'triggerMergeRitual' || step.outcome.status !== 'pending') {
      throw new Error(`${label}: the trigger step did not start a Merge Ritual waiting for its release.`);
    }
    const ritual = recording.rituals.find((candidate) => candidate.window === recorded.window);
    expect(ritual, `${label}: the ritual completed`).toBeDefined();
    expect(await step.outcome.result, `${label}: the triggerMergeRitual() call resolves with the summary`).toStrictEqual({
      status: 'resolved',
      value: ritual?.summary,
    });
  }
}

test('Property 13: conflict records exist exactly for concurrent edits with different values', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 13: Conflict records exist exactly for concurrent edits with different values
  // **Validates: Requirements 28.7, 29.1, 29.2, 29.3, 29.7, 29.8, 29.9, 29.11**
  const conflictsPerField: Record<string, number> = {
    'ledger-entry.voided': 0,
    'ledger-entry.noteOverride': 0,
    'patrol-checkpoint.status': 0,
    'patrol-checkpoint.note': 0,
  };
  const coverage = {
    rituals: 0,
    conflictsPerField,
    tieBreaks: 0,
    higherClockA: 0,
    higherClockB: 0,
    equalValueEdits: 0,
    oneSidedEdits: 0,
    differentFieldsOfOneEntity: 0,
    liveEdits: 0,
    liveCollisions: 0,
    onePeerSeveredWindows: 0,
    onePeerSeveredConflicts: 0,
    multiConflictRituals: 0,
    mixedEntityTypeRituals: 0,
    logContinued: 0,
    ritualsWithoutRecords: 0,
  };

  await fc.assert(
    fc.asyncProperty(preludeArb, partitionScenarioArb(), async (prelude, scenario) => {
      const harness = createHarness();
      await reachInSyncState(harness, prelude);
      expect(isInSync(harness.engine.getSnapshot()), 'the partition scenario starts In_Sync').toBe(true);

      const recording = await runScenario(scenario, harness);
      const expected = expectScenario(recording);
      expect(recording.rituals, 'one completed ritual per window').toHaveLength(scenario.windows.length);
      expect(expected.rituals, 'one oracle expectation per completed ritual').toHaveLength(recording.rituals.length);

      // The edits delivered while In_Sync are the Mutations the runtime model routes live, and the
      // engine routed every Mutation as the model says.
      recording.mutations.forEach((mutation, position) => {
        expect(
          mutation.delivery,
          `step ${mutation.step.index}: routing of ${mutation.kind} by ${mutation.peer} (${mutation.phase})`,
        ).toBe(expected.mutations[position]?.delivery);
      });

      // Requirement 29.9: only a completed ritual adds records; no other step changes the log, and
      // in particular no edit delivered while In_Sync does.
      for (const recorded of recording.steps) {
        if (recorded.kind === 'releaseRitual') continue;
        const { step } = recorded;
        expect(
          step.after.conflictAuditLog,
          `step ${step.index}: ${recorded.kind} (${recorded.phase}) adds no record`,
        ).toStrictEqual(step.before.conflictAuditLog);
      }

      let logLength = recording.initial.conflictAuditLog.length;
      for (const ritual of recording.rituals) {
        const expectation = expected.rituals[ritual.ordinal];
        if (expectation === undefined) throw new Error(`The oracle has no expectation for ritual ${ritual.ordinal}.`);
        logLength += expectation.records.length;
        expectRitualRecords(
          ritual,
          expectation,
          pendingOpsOf(recording, expected, ritual.ordinal),
          expected.auditLog.slice(0, logLength),
          `window ${ritual.window + 1} of ${scenario.windows.length}`,
        );

        // Coverage of the ritual's records and of the fields the oracle classed.
        const records = ritual.summary.conflicts;
        coverage.rituals += 1;
        for (const record of records) {
          const field = `${record.entityType}.${record.field}`;
          conflictsPerField[field] = (conflictsPerField[field] ?? 0) + 1;
          if (record.clockA === record.clockB) coverage.tieBreaks += 1;
          else if (record.clockA > record.clockB) coverage.higherClockA += 1;
          else coverage.higherClockB += 1;
        }
        const oneSidedPeersByEntity = new Map<string, Set<DevicePeerId>>();
        for (const field of expectation.fields) {
          if (field.outcome === 'equal-values') coverage.equalValueEdits += 1;
          if (field.outcome !== 'one-sided') continue;
          coverage.oneSidedEdits += 1;
          const entity = `${field.entityType} ${field.entityId}`;
          const peers = oneSidedPeersByEntity.get(entity) ?? new Set<DevicePeerId>();
          peers.add(field.lastEdits['device-a'] === undefined ? 'device-b' : 'device-a');
          oneSidedPeersByEntity.set(entity, peers);
        }
        if ([...oneSidedPeersByEntity.values()].some((peers) => peers.size === 2)) coverage.differentFieldsOfOneEntity += 1;
        if (records.length === 0) coverage.ritualsWithoutRecords += 1;
        if (records.length >= 2) coverage.multiConflictRituals += 1;
        if (ENTITY_TYPE_ORDER.every((entityType) => records.some((record) => record.entityType === entityType))) {
          coverage.mixedEntityTypeRituals += 1;
        }
        if (records.length > 0 && ritual.before.conflictAuditLog.length > 0) coverage.logContinued += 1;
        if (scenario.windows[ritual.window]?.severed.length === 1) {
          coverage.onePeerSeveredWindows += 1;
          if (records.length > 0) coverage.onePeerSeveredConflicts += 1;
        }
      }

      // Requirement 28.7: each trigger call resolves with its ritual's summary. The log ends as the oracle's.
      await expectTriggersResolveWithSummaries(recording);
      expect(harness.engine.getConflictAuditLog(), 'the Conflict_Audit_Log after the scenario').toStrictEqual(
        expected.auditLog,
      );

      // Coverage of edits delivered while In_Sync: live edits, and fields both Peers set live to different values.
      const liveWrites = new Map<string, { readonly peer: DevicePeerId; readonly value: unknown }[]>();
      recording.mutations.forEach((mutation, position) => {
        if (expected.mutations[position]?.delivery !== 'live') return;
        const writes = fieldWritesOf(mutation);
        if (writes.length > 0) coverage.liveEdits += 1;
        for (const { key, value } of writes) {
          const edits = liveWrites.get(key) ?? [];
          edits.push({ peer: mutation.peer, value });
          liveWrites.set(key, edits);
        }
      });
      for (const edits of liveWrites.values()) {
        const valuesA = edits.filter((edit) => edit.peer === 'device-a').map((edit) => edit.value);
        if (edits.some((edit) => edit.peer === 'device-b' && valuesA.some((value) => value !== edit.value))) {
          coverage.liveCollisions += 1;
        }
      }
    }),
    { numRuns: 200 },
  );

  // Each clause met cases where it is not trivially true, across the run set.
  const report = `Property 13 coverage: ${JSON.stringify(coverage)}`;
  await annotate(report);
  for (const [field, count] of Object.entries(conflictsPerField)) {
    expect(count, `${report} (Conflicts of ${field})`).toBeGreaterThan(0);
  }
  expect(coverage.tieBreaks, report).toBeGreaterThan(0);
  expect(coverage.higherClockA, report).toBeGreaterThan(0);
  expect(coverage.higherClockB, report).toBeGreaterThan(0);
  expect(coverage.equalValueEdits, report).toBeGreaterThan(0);
  expect(coverage.oneSidedEdits, report).toBeGreaterThan(0);
  expect(coverage.differentFieldsOfOneEntity, report).toBeGreaterThan(0);
  expect(coverage.liveEdits, report).toBeGreaterThan(0);
  expect(coverage.liveCollisions, report).toBeGreaterThan(0);
  expect(coverage.onePeerSeveredWindows, report).toBeGreaterThan(0);
  expect(coverage.onePeerSeveredConflicts, report).toBeGreaterThan(0);
  expect(coverage.multiConflictRituals, report).toBeGreaterThan(0);
  expect(coverage.mixedEntityTypeRituals, report).toBeGreaterThan(0);
  expect(coverage.logContinued, report).toBeGreaterThan(0);
  expect(coverage.ritualsWithoutRecords, report).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 14: The merge writes exactly the expected values into both replicas
// ---------------------------------------------------------------------------
//
// Each run brings the engine to an In_Sync state through the prelude (reachInSyncState, as in
// Property 13) and runs two partition scenarios: a generated one of 1 to 3 windows, then one window in
// which a Peer appends an entry and edits it before the ritual delivers both, a case the generated
// windows almost never contain (appendThenEditScenario). Every ritual they complete is checked
// against two references:
//   1. the scenario oracle (test/support/oracle.ts): its prediction of both Replicas (every ledger id
//      with its editable fields, and every checkpoint's editable fields and edit metadata), the
//      deciding edit of each touched field, and the source edit of each touched checkpoint's metadata;
//   2. the requirements, read from the recording without the oracle. A ritual delivers the Mutations
//      its window queued (the observed routing), and from those alone the test derives the value of
//      each touched field (Requirements 29.1, 29.2, 29.6, 29.7, and 29.8), the metadata of each
//      touched checkpoint (28.6), and the fields and entities no Pending_Op touched, which keep their
//      pre-merge values (28.8 when the ritual delivered nothing).
// A ritual's `before` snapshot is getSnapshot() just before completion (the ritual in progress, every
// queue full), so a field's pre-merge value is its value there; `after` is the snapshot just after.

/** The fields of a checkpoint's edit metadata (Requirement 28.6). */
const CHECKPOINT_METADATA_FIELDS: readonly string[] = ['deviceId', 'logicalClock', 'updatedAt'];

/** One Peer's counted edit of one field: its Logical_Clock stamp and the value it wrote. */
interface CountedEdit {
  readonly clock: number;
  readonly value: unknown;
}

/** Each Peer's counted edit of every editable field a ritual's delivered Pending_Ops set, keyed by fieldKeyOf. */
type CountedEdits = ReadonlyMap<string, Partial<ByPeer<CountedEdit>>>;

/** The Pending_Ops a completed ritual of a scenario delivered: the Mutations its window queued, in call order. */
function deliveredOpsOf(recording: ScenarioRecording, ritual: RecordedRitual): readonly RecordedMutation[] {
  return recording.mutations.filter((mutation) => mutation.window === ritual.window && mutation.delivery === 'queued');
}

/**
 * For each editable field the delivered Pending_Ops set, each Peer's edit with that Peer's highest
 * logical clock for the field: the edit that counts for a Concurrent_Edit (glossary).
 */
function countedEditsOf(delivered: readonly RecordedMutation[]): CountedEdits {
  const counted = new Map<string, Partial<ByPeer<CountedEdit>>>();
  for (const op of delivered) {
    for (const { key, value } of fieldWritesOf(op)) {
      const edits = counted.get(key) ?? {};
      const current = edits[op.peer];
      if (current === undefined || op.clock > current.clock) edits[op.peer] = { clock: op.clock, value };
      counted.set(key, edits);
    }
  }
  return counted;
}

/**
 * The value a touched field must hold after the merge, by the requirements alone: a Conflict takes the
 * value with the higher logical clock, device-b's on equal clocks (29.1, 29.2); a one-sided edit (29.7)
 * and concurrent edits with equal values (29.8) apply their value.
 */
function requiredValueOf(edits: Partial<ByPeer<CountedEdit>>): unknown {
  const editA = edits['device-a'];
  const editB = edits['device-b'];
  if (editA !== undefined && editB !== undefined && editA.value !== editB.value) {
    return editA.clock > editB.clock ? editA.value : editB.value;
  }
  return (editA ?? editB)?.value;
}

/** Requirement 28.6: a checkpoint's delivered update with the highest logical clock; equal clocks pick device-b. */
function metadataSourceOf(updates: readonly RecordedCheckpointUpdate[]): RecordedCheckpointUpdate {
  const highest = Math.max(...updates.map(({ clock }) => clock));
  const atHighest = updates.filter(({ clock }) => clock === highest);
  const source = atHighest.find(({ peer }) => peer === 'device-b') ?? atHighest[0];
  if (source === undefined) throw new Error('metadataSourceOf: a touched checkpoint has at least one delivered update.');
  return source;
}

/** A checkpoint's edit metadata. */
function metadataOf(checkpoint: PatrolCheckpoint): CheckpointMetadata {
  const { deviceId, logicalClock, updatedAt } = checkpoint;
  return { deviceId, logicalClock, updatedAt };
}

/** The metadata an update writes (Requirement 26.2): its Peer, its Logical_Clock stamp, and the Time_Source value its call read. */
function editMetadataOf(update: RecordedCheckpointUpdate): CheckpointMetadata {
  const [updatedAt] = update.timeValues;
  if (update.timeValues.length !== 1 || updatedAt === undefined) {
    throw new Error(`step ${update.step.index}: updateCheckpoint read ${update.timeValues.length} Time_Source values, not one.`);
  }
  return { deviceId: update.peer, logicalClock: update.clock, updatedAt };
}

/** The value of one own field of an entity; undefined when the entity has no such key (an unset noteOverride). */
function fieldOf(entity: object, field: string): unknown {
  return Object.entries(entity).find(([key]) => key === field)?.[1];
}

/** An entity's own fields as a plain object, without the named ones. */
function withoutFields(entity: object, fields: ReadonlySet<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(entity).filter(([key]) => !fields.has(key)));
}

/** The value one editable field holds in a Replica; undefined when the Replica lacks the entity or the field is unset. */
function fieldValueIn(replica: PeerSnapshot, ref: FieldRef): unknown {
  const entities: readonly { readonly id: string }[] =
    ref.entityType === 'ledger-entry' ? replica.ledgerEntries : replica.checkpoints;
  const entity = entities.find(({ id }) => id === ref.entityId);
  return entity === undefined ? undefined : fieldOf(entity, ref.field);
}

/** A Replica's ledger ids, ascending by UTF-16 code units. */
function ledgerIdsOf(replica: PeerSnapshot): string[] {
  return replica.ledgerEntries.map(({ id }) => id).sort(compareCodeUnits);
}

/**
 * One entity copy after the merge, by the requirements: each editable field a delivered Pending_Op set
 * holds requiredValueOf its counted edits, and every other field equals `base`, the copy's pre-merge
 * value. `metadataTouched` leaves a touched checkpoint's metadata to the Requirement 28.6 check.
 * Returns the number of touched editable fields.
 */
function expectCopyMerged(
  entityType: SyncedEntityType,
  copy: LedgerEntry | PatrolCheckpoint,
  base: LedgerEntry | PatrolCheckpoint | undefined,
  counted: CountedEdits,
  metadataTouched: boolean,
  where: string,
): number {
  if (base === undefined) {
    throw new Error(`${where}: neither held before the merge nor appended by the other Peer through a delivered Pending_Op.`);
  }
  const leftOut = new Set<string>(metadataTouched ? CHECKPOINT_METADATA_FIELDS : []);
  let touchedEditable = 0;
  for (const field of EDITABLE_FIELD_ORDER[entityType]) {
    const edits = counted.get(fieldKeyOf({ entityType, entityId: copy.id, field }));
    if (edits === undefined) continue;
    leftOut.add(field);
    touchedEditable += 1;
    expect(fieldOf(copy, field), `${where}: ${field}, set by a delivered Pending_Op`).toBe(requiredValueOf(edits));
  }
  expect(withoutFields(copy, leftOut), `${where}: the fields no Pending_Op touched keep their pre-merge values`).toStrictEqual(
    withoutFields(base, leftOut),
  );
  return touchedEditable;
}

/** Counts of the cases Property 14's clauses met, over the run set. */
interface MergedValuesCoverage {
  rituals: number;
  /** Conflicts per `<entity type>.<field> won by <peer>`. */
  readonly conflictWinners: Record<string, number>;
  tieBreaks: number;
  /** Conflicts whose winning edit was called before the losing one, so arrival order would pick the loser. */
  conflictsWonByEarlierCall: number;
  equalValueEdits: number;
  oneSidedEdits: number;
  /** Rituals with an entity whose two editable fields were each set by a different Peer alone. */
  differentFieldsOfOneEntity: number;
  metadataTieBreaks: number;
  /** Touched checkpoints whose metadata source is not their last delivered update in call order. */
  metadataFromEarlierCall: number;
  /** Entity copies no Pending_Op touched, in rituals that delivered some. */
  untouchedEntities: number;
  /** Entity copies with one editable field touched and the other not. */
  untouchedFieldsOfTouchedEntities: number;
  /** Entries a Replica gained from the other Peer's delivered appends. */
  entriesGained: number;
  /** Appended entries no delivered edit touched, checked as created in both Replicas. */
  appendsAsCreated: number;
  /** Gained entries that a delivered edit by their creator changed from the entry as created. */
  appendsEditedBeforeDelivery: number;
  emptyRituals: number;
}

/**
 * Every clause of Property 14 for one completed ritual of a partition scenario: first against the
 * scenario oracle, then against the requirements read from the recording.
 */
function expectMergedValues(
  recording: ScenarioRecording,
  ritual: RecordedRitual,
  expectation: RitualExpectation,
  label: string,
  coverage: MergedValuesCoverage,
): void {
  const { summary, before, after } = ritual;
  expect(before.mergeRitualInProgress, `${label}: the ritual was in progress just before completion`).toBe(true);

  // The edits the ritual delivered: the Mutations its window queued, which are each Peer's
  // Pending_Ops just before completion.
  const delivered = deliveredOpsOf(recording, ritual);
  for (const peer of PEERS) {
    expect(
      delivered.filter((op) => op.peer === peer).length,
      `${label}: the ${peer} Mutations this window queued are its Pending_Ops`,
    ).toBe(before.peers[peer].pendingOpsCount);
  }
  const counted = countedEditsOf(delivered);
  const updatesByPost = new Map<string, RecordedCheckpointUpdate[]>();
  const appends = new Map<string, RecordedAppend>();
  for (const op of delivered) {
    if (op.kind === 'appendLedgerEntry') appends.set(op.result.id, op);
    if (op.kind !== 'updateCheckpoint') continue;
    const updates = updatesByPost.get(op.postId) ?? [];
    updates.push(op);
    updatesByPost.set(op.postId, updates);
  }

  // --- Against the scenario oracle.
  // Both references name the same touched fields, touched checkpoints, and appended entries.
  expect(expectation.fields.map(fieldKeyOf).sort(), `${label}: the touched fields`).toStrictEqual([...counted.keys()].sort());
  expect(expectation.checkpointMetadata.map(({ postId }) => postId), `${label}: the touched checkpoints`).toStrictEqual(
    [...updatesByPost.keys()].sort(compareCodeUnits),
  );
  for (const peer of PEERS) {
    expect(expectation.appendedIds[peer], `${label}: the entries ${peer} appended through Pending_Ops`).toStrictEqual(
      [...appends.values()].filter((append) => append.peer === peer).map(({ result }) => result.id),
    );
  }

  // Each Replica holds exactly the oracle's ledger ids, editable field values, and checkpoint metadata.
  for (const peer of PEERS) {
    expect(ledgerIdsOf(after.peers[peer]), `${label}: the ${peer} ledger ids`).toStrictEqual(expectation.ledgerIds);
    expect(replicaView(after.peers[peer]), `${label}: the ${peer} replica`).toStrictEqual(expectation.replica);
  }

  // Each touched field holds, in both Replicas, the value of its deciding edit: the winner of a
  // Conflict, otherwise the touching Peer's last edit or the equal value both Peers wrote.
  for (const field of expectation.fields) {
    const where = `${label}: ${fieldKeyOf(field)} (${field.outcome})`;
    const deciding =
      field.outcome === 'conflict' ? field.winner : (field.lastEdits['device-a'] ?? field.lastEdits['device-b']);
    expect(deciding, `${where} has a deciding edit`).toBeDefined();
    for (const peer of PEERS) {
      expect(fieldValueIn(after.peers[peer], field), `${where} in ${peer}`).toBe(deciding?.value);
    }
  }

  // Each touched checkpoint carries, in both Replicas, the metadata of the oracle's source edit: a
  // delivered update of that checkpoint.
  for (const merge of expectation.checkpointMetadata) {
    const source = updatesByPost.get(merge.postId)?.find(({ step }) => step.index === merge.stepIndex);
    if (source === undefined) {
      throw new Error(`${label}: the oracle's metadata source of ${merge.postId} (step ${merge.stepIndex}) is no delivered update of it.`);
    }
    expect(merge.metadata, `${label}: the oracle's metadata of ${merge.postId}`).toStrictEqual(editMetadataOf(source));
    for (const peer of PEERS) {
      const checkpoint = after.peers[peer].checkpoints.find(({ id }) => id === merge.postId);
      expect(checkpoint && metadataOf(checkpoint), `${label}: the metadata of ${merge.postId} in ${peer}`).toStrictEqual(
        merge.metadata,
      );
    }
  }

  // Entries appended through Pending_Ops reach both Replicas as created: an entry no delivered edit
  // touched equals the entry its appendLedgerEntry call resolved with, not voided and without noteOverride.
  for (const peer of PEERS) {
    for (const id of expectation.appendedIds[peer]) {
      const created = appends.get(id)?.result;
      const edited = EDITABLE_FIELD_ORDER['ledger-entry'].some((field) =>
        counted.has(fieldKeyOf({ entityType: 'ledger-entry', entityId: id, field })),
      );
      if (created === undefined || edited) continue; // an edited entry's untouched fields are checked below
      expect(created.voided, `${label}: ${id} is created not voided`).toBe(false);
      expect(Object.hasOwn(created, 'noteOverride'), `${label}: ${id} is created without noteOverride`).toBe(false);
      for (const holder of PEERS) {
        const entry = after.peers[holder].ledgerEntries.find((candidate) => candidate.id === id);
        expect(entry, `${label}: ${id}, appended by ${peer}, in ${holder} as created`).toStrictEqual(created);
      }
      coverage.appendsAsCreated += 1;
    }
  }

  // --- Against the requirements, from the recording alone.
  // Requirement 29.6: the winningValue of every Conflict the ritual resolved is in the conflicted
  // field of both Replicas.
  for (const record of summary.conflicts) {
    for (const peer of PEERS) {
      expect(fieldValueIn(after.peers[peer], record), `${label}: ${record.id} (${fieldKeyOf(record)}) in ${peer}`).toBe(
        record.winningValue,
      );
    }
  }

  // Requirement 28.6: a touched checkpoint takes deviceId, logicalClock, and updatedAt from its
  // delivered update with the highest logical clock, device-b's on equal clocks.
  for (const [postId, updates] of updatesByPost) {
    const source = metadataSourceOf(updates);
    const highest = Math.max(...updates.map(({ clock }) => clock));
    for (const peer of PEERS) {
      const checkpoint = after.peers[peer].checkpoints.find(({ id }) => id === postId);
      expect(checkpoint?.logicalClock, `${label}: ${postId} in ${peer} has the highest clock of its delivered updates`).toBe(
        highest,
      );
      expect(checkpoint && metadataOf(checkpoint), `${label}: the metadata of ${postId} in ${peer}`).toStrictEqual(
        editMetadataOf(source),
      );
    }
    if (updates.some(({ peer, clock }) => peer !== source.peer && clock === source.clock)) coverage.metadataTieBreaks += 1;
    if (updates.some(({ step }) => step.index > source.step.index)) coverage.metadataFromEarlierCall += 1;
  }

  // Every copy in both Replicas: each touched editable field holds the value its counted edits require,
  // and every field no Pending_Op touched keeps its pre-merge value. A Replica holds exactly the ledger
  // ids either Replica held before the merge; an entry it gains starts from the entry as created.
  const heldBefore = [...new Set(PEERS.flatMap((peer) => ledgerIdsOf(before.peers[peer])))].sort(compareCodeUnits);
  for (const peer of PEERS) {
    const was = before.peers[peer];
    const now = after.peers[peer];
    expect(ledgerIdsOf(now), `${label}: the ${peer} ledger ids are those either Replica held before`).toStrictEqual(heldBefore);
    expect(now.checkpoints.map(({ id }) => id), `${label}: the ${peer} checkpoint ids`).toStrictEqual(
      was.checkpoints.map(({ id }) => id),
    );
    const countCopy = (touchedEditable: number, editableFields: number): void => {
      if (delivered.length === 0) return;
      if (touchedEditable === 0) coverage.untouchedEntities += 1;
      else if (touchedEditable < editableFields) coverage.untouchedFieldsOfTouchedEntities += 1;
    };
    for (const entry of now.ledgerEntries) {
      const ownCopy = was.ledgerEntries.find(({ id }) => id === entry.id);
      const gained = appends.get(entry.id);
      const base = ownCopy ?? (gained?.peer === otherPeer(peer) ? gained.result : undefined);
      const touched = expectCopyMerged('ledger-entry', entry, base, counted, false, `${label}: ${entry.id} in ${peer}`);
      countCopy(touched, EDITABLE_FIELD_ORDER['ledger-entry'].length);
      if (ownCopy !== undefined || base === undefined) continue;
      coverage.entriesGained += 1;
      // A gained entry its creator edited before delivery: the merge wrote the edit into the gained copy.
      if (entry.voided !== base.voided || entry.noteOverride !== base.noteOverride) coverage.appendsEditedBeforeDelivery += 1;
    }
    for (const checkpoint of now.checkpoints) {
      const base = was.checkpoints.find(({ id }) => id === checkpoint.id);
      const metadataTouched = updatesByPost.has(checkpoint.id);
      const where = `${label}: ${checkpoint.id} in ${peer}`;
      const touched = expectCopyMerged('patrol-checkpoint', checkpoint, base, counted, metadataTouched, where);
      countCopy(touched, EDITABLE_FIELD_ORDER['patrol-checkpoint'].length);
    }
  }

  // Requirement 28.8: a ritual that delivered no Pending_Op leaves the data of both Replicas unchanged
  // and adds no ConflictResolutionRecord.
  if (delivered.length === 0) {
    expect(summary.conflicts, `${label}: the records of a ritual with no Pending_Ops`).toStrictEqual([]);
    expect(after.conflictAuditLog, `${label}: the log after a ritual with no Pending_Ops`).toStrictEqual(before.conflictAuditLog);
    for (const peer of PEERS) {
      expect(after.peers[peer].ledgerEntries, `${label}: the ${peer} ledger after a ritual with no Pending_Ops`).toStrictEqual(
        before.peers[peer].ledgerEntries,
      );
      expect(after.peers[peer].checkpoints, `${label}: the ${peer} checkpoints after a ritual with no Pending_Ops`).toStrictEqual(
        before.peers[peer].checkpoints,
      );
    }
    coverage.emptyRituals += 1;
  }

  // Coverage of the field outcomes the oracle classed.
  coverage.rituals += 1;
  const oneSidedPeersByEntity = new Map<string, Set<DevicePeerId>>();
  for (const field of expectation.fields) {
    if (field.outcome === 'equal-values') coverage.equalValueEdits += 1;
    if (field.outcome === 'one-sided') {
      coverage.oneSidedEdits += 1;
      const entity = `${field.entityType} ${field.entityId}`;
      const peers = oneSidedPeersByEntity.get(entity) ?? new Set<DevicePeerId>();
      peers.add(field.lastEdits['device-a'] === undefined ? 'device-b' : 'device-a');
      oneSidedPeersByEntity.set(entity, peers);
    }
    const { winner } = field;
    if (field.outcome !== 'conflict' || winner === undefined) continue;
    const kind = `${field.entityType}.${field.field} won by ${winner.peer}`;
    coverage.conflictWinners[kind] = (coverage.conflictWinners[kind] ?? 0) + 1;
    if (field.tieBreak) coverage.tieBreaks += 1;
    const loser = field.lastEdits[otherPeer(winner.peer)];
    if (loser !== undefined && winner.stepIndex < loser.stepIndex) coverage.conflictsWonByEarlierCall += 1;
  }
  if ([...oneSidedPeersByEntity.values()].some((peers) => peers.size === 2)) coverage.differentFieldsOfOneEntity += 1;
}

/**
 * Runs a partition scenario on an In_Sync harness, asks the scenario oracle what each of its rituals
 * must write, and checks every ritual with expectMergedValues. Returns the recording.
 */
async function expectScenarioMerges(
  harness: Harness,
  scenario: PartitionScenario,
  name: string,
  coverage: MergedValuesCoverage,
): Promise<ScenarioRecording> {
  expect(isInSync(harness.engine.getSnapshot()), `${name} starts In_Sync`).toBe(true);
  const recording = await runScenario(scenario, harness);
  const expected = expectScenario(recording);
  expect(recording.rituals, `${name}: one completed ritual per window`).toHaveLength(scenario.windows.length);
  expect(expected.rituals, `${name}: one oracle expectation per completed ritual`).toHaveLength(recording.rituals.length);

  // The engine routed every Mutation as the oracle's runtime model says, so both references speak of
  // the same Pending_Ops: the Mutations a window queued, which that window's ritual delivers.
  recording.mutations.forEach((mutation, position) => {
    const routing = expected.mutations[position];
    const where = `${name}, step ${mutation.step.index}: ${mutation.kind} by ${mutation.peer} (${mutation.phase})`;
    expect(mutation.delivery, `${where}: routing`).toBe(routing?.delivery);
    expect(routing?.ritual, `${where}: the ritual that delivers it`).toBe(
      mutation.delivery === 'queued' ? mutation.window : undefined,
    );
  });

  for (const ritual of recording.rituals) {
    const expectation = expected.rituals[ritual.ordinal];
    if (expectation === undefined) throw new Error(`${name}: the oracle has no expectation for ritual ${ritual.ordinal}.`);
    expectMergedValues(recording, ritual, expectation, `${name}, window ${ritual.window + 1} of ${scenario.windows.length}`, coverage);
  }
  return recording;
}

/** The generated part of the append-then-edit window: the append (its Peer and input) and the edit's patch. */
interface AppendThenEditPlan {
  readonly append: AppendLedgerEntryCommand;
  readonly patch: LedgerMetaPatch;
}

const appendThenEditPlanArb: fc.Arbitrary<AppendThenEditPlan> = fc.record({
  append: appendLedgerEntryCommandArb,
  patch: ledgerMetaPatchArb,
});

/**
 * A one-window partition scenario that the generated scenarios almost never contain: a Peer severed,
 * it appends an entry and then edits that entry, so the other Replica gains an entry a delivered edit
 * touched. The edit's index target comes from the state the window starts from: the new entry's
 * creation clock is the highest in its Replica (Requirement 24.4), so it is last in pick order
 * (targetIds in test/support/harness.ts), at an index equal to the number of entries before it.
 */
function appendThenEditScenario(start: EngineSnapshot, plan: AppendThenEditPlan): PartitionScenario {
  const { append, patch } = plan;
  const { peer } = append;
  const index = start.peers[peer].ledgerEntries.length;
  const edit: EditLedgerMetaCommand = { kind: 'editLedgerMeta', peer, target: { by: 'index', index }, patch };
  const window: PartitionWindow = {
    inSync: [],
    severed: [peer],
    offline: [append, edit],
    restored: [peer],
    betweenRestores: [],
    beforeTrigger: [],
    duringRitual: [],
  };
  return { windows: [window] };
}

test('Property 14: the merge writes exactly the expected values into both replicas', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 14: The merge writes exactly the expected values into both replicas
  // **Validates: Requirements 28.6, 28.8, 29.6**
  const conflictWinners: Record<string, number> = {};
  for (const entityType of ENTITY_TYPE_ORDER) {
    for (const field of EDITABLE_FIELD_ORDER[entityType]) {
      for (const peer of PEERS) conflictWinners[`${entityType}.${field} won by ${peer}`] = 0;
    }
  }
  const coverage: MergedValuesCoverage = {
    rituals: 0,
    conflictWinners,
    tieBreaks: 0,
    conflictsWonByEarlierCall: 0,
    equalValueEdits: 0,
    oneSidedEdits: 0,
    differentFieldsOfOneEntity: 0,
    metadataTieBreaks: 0,
    metadataFromEarlierCall: 0,
    untouchedEntities: 0,
    untouchedFieldsOfTouchedEntities: 0,
    entriesGained: 0,
    appendsAsCreated: 0,
    appendsEditedBeforeDelivery: 0,
    emptyRituals: 0,
  };

  await fc.assert(
    fc.asyncProperty(preludeArb, partitionScenarioArb(), appendThenEditPlanArb, async (prelude, scenario, plan) => {
      const harness = createHarness();
      await reachInSyncState(harness, prelude);
      await expectScenarioMerges(harness, scenario, 'scenario', coverage);

      // Then one more partition scenario from the In_Sync state the last ritual left: an entry appended
      // and edited by its creator before the ritual delivers both.
      const followUp = await expectScenarioMerges(
        harness,
        appendThenEditScenario(harness.engine.getSnapshot(), plan),
        'append-then-edit window',
        coverage,
      );
      const [append, edit] = followUp.mutations;
      expect(
        edit?.kind === 'editLedgerMeta' ? edit.entryId : undefined,
        'the append-then-edit window edits the entry its append created',
      ).toBe(append?.kind === 'appendLedgerEntry' ? append.result.id : undefined);
    }),
    { numRuns: 200 },
  );

  // Each clause met cases where it is not trivially true, across the run set.
  const report = `Property 14 coverage: ${JSON.stringify(coverage)}`;
  await annotate(report);
  for (const [kind, count] of Object.entries(conflictWinners)) {
    expect(count, `${report} (Conflicts of ${kind})`).toBeGreaterThan(0);
  }
  expect(coverage.tieBreaks, report).toBeGreaterThan(0);
  expect(coverage.conflictsWonByEarlierCall, report).toBeGreaterThan(0);
  expect(coverage.equalValueEdits, report).toBeGreaterThan(0);
  expect(coverage.oneSidedEdits, report).toBeGreaterThan(0);
  expect(coverage.differentFieldsOfOneEntity, report).toBeGreaterThan(0);
  expect(coverage.metadataTieBreaks, report).toBeGreaterThan(0);
  expect(coverage.metadataFromEarlierCall, report).toBeGreaterThan(0);
  expect(coverage.untouchedEntities, report).toBeGreaterThan(0);
  expect(coverage.untouchedFieldsOfTouchedEntities, report).toBeGreaterThan(0);
  expect(coverage.entriesGained, report).toBeGreaterThan(0);
  expect(coverage.appendsAsCreated, report).toBeGreaterThan(0);
  expect(coverage.appendsEditedBeforeDelivery, report).toBeGreaterThan(0);
  expect(coverage.emptyRituals, report).toBeGreaterThan(0);
});

// ---------------------------------------------------------------------------
// Property 15: The audit log is the ordered history of all merges
// ---------------------------------------------------------------------------
//
// Each run drives one harness through two generated command sequences (engineCommandsArb with
// outages, run through fc.asyncModelRun). A sequence mixes Mutations, signal changes, invalid calls,
// Merge Rituals that complete, rituals whose wait fails, Mutations during rituals, and resets,
// accepted or rejected during a ritual. When a sequence leaves a ritual waiting, a resetSampleData()
// call during it must be rejected, and then the ritual completes. Each sequence ends with one more
// resetSampleData() call. The second sequence starts from the state that reset left, so its log must
// hold only the records created after the reset.
//
// The test keeps its own model of the Conflict_Audit_Log, built from the step records alone: a
// completed Merge Ritual (a release step that resolves with a summary) appends copies of its
// summary's `conflicts`; an accepted reset (a resetSampleData() call that resolves) empties it; any
// other step, a failed ritual and a rejected reset included, leaves it as it was. After every step:
//   1. getConflictAuditLog() is deep-equal to the model: the concatenation, in completion order, of
//      the `conflicts` of every ritual completed since construction or the last reset (29.12); it
//      is empty after an accepted reset;
//   2. its ids are conflict-1 to conflict-n, without repeats (29.13);
//   3. it is what design C11 makes it: getSnapshot().conflictAuditLog, a frozen array of frozen
//      records that is replaced, never mutated. It keeps its reference while it does not change,
//      the array it replaces still holds what it held, and the records already in it stay the same
//      objects in the same places until a reset removes them.
// At the end of each sequence the log is also compared with the summaries in the harness's step
// records, without the model, and after the closing reset it must be empty.

const RESET_SAMPLE_DATA: ResetSampleDataCommand = Object.freeze({ kind: 'resetSampleData' });

/**
 * Sequences of up to 40 items, with whole outages weighted 3 against 10 for a single command, so
 * multi-merge histories with Conflicts are common: CommandSequenceOptions.outageWeight measures about
 * half of such sequences holding a Conflict and one in six holding two or more conflicting merges.
 * Resets, failed rituals, and invalid calls keep their default weights.
 */
const AUDIT_LOG_SEQUENCE: CommandSequenceOptions = { outageWeight: 3 };

/** A step whose resetSampleData() call resolved: an accepted reset, which empties the log. */
function isAcceptedReset(step: StepRecord): boolean {
  return step.kind === 'resetSampleData' && step.outcome.status === 'resolved';
}

/** What a step does to the expected log: a completed ritual appends its summary's records; an accepted reset empties it. */
function auditLogEffectOf(step: StepRecord): {
  readonly appended: readonly ConflictResolutionRecord[];
  readonly cleared: boolean;
} {
  if (step.kind === 'releaseRitual' && step.outcome.status === 'resolved') {
    return { appended: step.outcome.value.conflicts, cleared: false };
  }
  return { appended: [], cleared: isAcceptedReset(step) };
}

/** The expected Conflict_Audit_Log of one run, and what the test remembers between steps. */
interface AuditLogModel {
  /** Copies of the records of every ritual completed since construction or the last accepted reset, in completion order. */
  readonly expected: ConflictResolutionRecord[];
  /** How many of those rituals created records. */
  recordRituals: number;
  /** getConflictAuditLog() after the previous step; before the first step, the new engine's log. */
  lastLog: readonly ConflictResolutionRecord[];
  /** For coverage: per Peer, the last value its queued edits wrote into each editable field (fieldKeyOf). */
  readonly queuedWrites: ByPeer<Map<string, unknown>>;
  /** For coverage: an accepted reset has emptied a log that held records. */
  clearedRecords: boolean;
  /** For coverage: the log has held the records of two or more rituals at once. */
  multiMerge: boolean;
}

/** Counts of the cases Property 15's clauses met, over the run set. */
interface AuditLogCoverage {
  /** Completed rituals that created records. */
  recordRituals: number;
  /** Of those, rituals whose records followed earlier ones, so their ids continue the log. */
  continuedLogs: number;
  /** Runs whose log held the records of two or more rituals at once. */
  multiMergeRuns: number;
  /** Completed rituals that created no record while the log held some: the log keeps its reference. */
  recordFreeRitualsOnRecords: number;
  /** Failed rituals (wait rejected) while the Peers' queued edits held a Conflict: the log must not change. */
  failedRitualsWithConflictWaiting: number;
  /** Resets rejected during a ritual while the log held records: the log must not change. */
  rejectedResetsOnRecords: number;
  /** Accepted resets that emptied a log holding records. */
  resetsClearingRecords: number;
  /** Rituals that created records after a reset had emptied a log holding records: the ids start again at conflict-1. */
  recordsAfterClearingReset: number;
  /** First sequences that never called resetSampleData() and ended with records in the log. */
  resetFreeSequencesWithRecords: number;
  /** The longest log seen. */
  longestLog: number;
}

/** Updates the record of each Peer's queued field writes after one step (coverage only). */
function trackQueuedWrites(writes: ByPeer<Map<string, unknown>>, step: StepRecord): void {
  if ((step.kind === 'releaseRitual' && step.outcome.status === 'resolved') || isAcceptedReset(step)) {
    // A completed ritual delivers both queues and a reset empties them; a failed ritual keeps them.
    for (const peer of PEERS) writes[peer].clear();
    return;
  }
  if (step.kind !== 'editLedgerMeta' && step.kind !== 'updateCheckpoint') return;
  const actor = step.command.peer;
  const peer = PEERS.find((candidate) => candidate === actor);
  const entityId = step.targetId;
  const patch = step.command.patch;
  if (step.outcome.status !== 'resolved' || peer === undefined || typeof entityId !== 'string') return;
  if (typeof patch !== 'object' || patch === null) return;
  // A queued edit raises the acting Peer's Pending_Op count; an edit delivered while In_Sync does not.
  if (step.after.peers[peer].pendingOpsCount <= step.before.peers[peer].pendingOpsCount) return;
  const entityType: SyncedEntityType = step.kind === 'editLedgerMeta' ? 'ledger-entry' : 'patrol-checkpoint';
  for (const field of EDITABLE_FIELD_ORDER[entityType]) {
    const value = fieldOf(patch, field);
    if (value !== undefined) writes[peer].set(fieldKeyOf({ entityType, entityId, field }), value);
  }
}

/** Whether the Peers' queued edits leave some field with two different values: a Conflict for the next completed ritual. */
function conflictWaitingIn(writes: ByPeer<ReadonlyMap<string, unknown>>): boolean {
  const writesB = writes['device-b'];
  return [...writes['device-a']].some(([key, value]) => writesB.has(key) && writesB.get(key) !== value);
}

/** Every per-step clause of Property 15 for one step; `model` holds the log the previous step left. */
function checkAuditLogStep(
  engine: RevenantEngine,
  model: AuditLogModel,
  step: StepRecord,
  label: string,
  coverage: AuditLogCoverage,
): void {
  const previousLog = model.lastLog;
  const previousExpected: readonly ConflictResolutionRecord[] = [...model.expected];
  const conflictWaiting = conflictWaitingIn(model.queuedWrites);

  // The model: a completed ritual appends copies of its records; an accepted reset empties the log.
  const { appended, cleared } = auditLogEffectOf(step);
  if (cleared) {
    model.expected.length = 0;
    model.recordRituals = 0;
  }
  model.expected.push(...appended.map((record) => ({ ...record })));
  if (appended.length > 0) model.recordRituals += 1;
  trackQueuedWrites(model.queuedWrites, step);

  const log = engine.getConflictAuditLog();
  model.lastLog = log;

  // Requirement 29.12: every record created since construction or the last reset, in creation order,
  // which is the concatenation, in completion order, of the completed rituals' `conflicts`.
  expect(log, `${label}: the log holds the records of the rituals completed since the last reset`).toStrictEqual(
    model.expected,
  );
  if (cleared) expect(log, `${label}: the log after an accepted reset`).toHaveLength(0);

  // Requirement 29.13: the ids are conflict-1 to conflict-n, without repeats.
  const ids = log.map(({ id }) => id);
  expect(ids, `${label}: the record ids`).toStrictEqual(ids.map((_, position) => `conflict-${position + 1}`));
  expect(new Set(ids).size, `${label}: no id repeats`).toBe(ids.length);

  // Design C11: the log is getSnapshot().conflictAuditLog, a frozen array of frozen records that is
  // replaced, never mutated.
  expect(log, `${label}: getConflictAuditLog() is getSnapshot().conflictAuditLog`).toBe(
    engine.getSnapshot().conflictAuditLog,
  );
  expect(Object.isFrozen(log), `${label}: the log array is frozen`).toBe(true);
  expect(log.every((record) => Object.isFrozen(record)), `${label}: every record is frozen`).toBe(true);
  const changed = appended.length > 0 || (cleared && previousExpected.length > 0);
  if (!changed) {
    // Rejected calls, failed rituals, rituals without records, and every other step keep the reference.
    expect(log, `${label}: the log keeps its reference while it does not change`).toBe(previousLog);
  } else {
    expect(previousLog, `${label}: the replaced log array still holds what it held`).toStrictEqual(previousExpected);
  }
  if (appended.length > 0) {
    expect(
      previousLog.every((record, position) => log[position] === record),
      `${label}: the records already in the log stay the same objects in the same places`,
    ).toBe(true);
  }

  // Coverage.
  coverage.longestLog = Math.max(coverage.longestLog, log.length);
  if (model.recordRituals >= 2) model.multiMerge = true;
  if (appended.length > 0) {
    coverage.recordRituals += 1;
    if (previousExpected.length > 0) coverage.continuedLogs += 1;
    if (model.clearedRecords) coverage.recordsAfterClearingReset += 1;
  } else if (step.kind === 'releaseRitual' && step.outcome.status === 'resolved' && log.length > 0) {
    coverage.recordFreeRitualsOnRecords += 1;
  }
  if (cleared && previousExpected.length > 0) {
    coverage.resetsClearingRecords += 1;
    model.clearedRecords = true;
  }
  if (step.kind === 'resetSampleData' && step.outcome.status === 'rejected' && log.length > 0) {
    coverage.rejectedResetsOnRecords += 1;
  }
  if (step.kind === 'failRitual' && step.outcome.status === 'rejected' && conflictWaiting) {
    coverage.failedRitualsWithConflictWaiting += 1;
  }
}

test('Property 15: the audit log is the ordered history of all merges', async ({ annotate }) => {
  // Feature: revenant-foundation, Property 15: The audit log is the ordered history of all merges
  // **Validates: Requirements 29.12, 29.13**
  const coverage: AuditLogCoverage = {
    recordRituals: 0,
    continuedLogs: 0,
    multiMergeRuns: 0,
    recordFreeRitualsOnRecords: 0,
    failedRitualsWithConflictWaiting: 0,
    rejectedResetsOnRecords: 0,
    resetsClearingRecords: 0,
    recordsAfterClearingReset: 0,
    resetFreeSequencesWithRecords: 0,
    longestLog: 0,
  };

  await fc.assert(
    fc.asyncProperty(
      engineCommandsArb<StepRecord>(AUDIT_LOG_SEQUENCE),
      engineCommandsArb<StepRecord>(AUDIT_LOG_SEQUENCE),
      async (first, second) => {
        const harness = createHarness();
        const { engine } = harness;
        const initialLog = engine.getConflictAuditLog();
        expect(initialLog, 'the log of a new engine').toStrictEqual([]);
        const model: AuditLogModel = {
          expected: [],
          recordRituals: 0,
          lastLog: initialLog,
          queuedWrites: { 'device-a': new Map(), 'device-b': new Map() },
          clearedRecords: false,
          multiMerge: false,
        };

        for (const [position, commands] of [first, second].entries()) {
          const name = `sequence ${position + 1}`;
          const onStep = (step: StepRecord): void => {
            checkAuditLogStep(engine, model, step, `${name}, step ${step.index} ${describeCommand(step.command)}`, coverage);
          };

          // The generated commands, each checked as its own step. When they leave a ritual waiting, a
          // reset called during it is rejected and must leave the log as it was; then the ritual completes.
          await fc.asyncModelRun(() => ({ model: { onStep }, real: harness }), commands);
          if (harness.delay.pendingWaits() > 0) {
            const rejectedReset = await harness.run(RESET_SAMPLE_DATA);
            onStep(rejectedReset);
            expect(rejectedReset.outcome.status, `${name}: resetSampleData() during a Merge Ritual is rejected`).toBe(
              'rejected',
            );
          }
          while (harness.delay.pendingWaits() > 0) onStep(await harness.run(RELEASE_RITUAL));

          // Property 15 as stated, from the step records without the model: the log is the
          // concatenation, in completion order, of the `conflicts` of every completed ritual's
          // summary since the last accepted reset (since construction when there was none).
          const steps = harness.steps;
          const sinceReset = steps.slice(steps.findLastIndex(isAcceptedReset) + 1);
          expect(engine.getConflictAuditLog(), `${name}: the log against the ritual summaries`).toStrictEqual(
            completedRituals(sinceReset).flatMap(({ summary }) => summary.conflicts),
          );
          const calledReset = steps.some((step) => step.kind === 'resetSampleData');
          if (position === 0 && !calledReset && engine.getConflictAuditLog().length > 0) {
            coverage.resetFreeSequencesWithRecords += 1;
          }

          // The sequence ends with resetSampleData(). No ritual is in progress, so the call resolves,
          // and the log is empty.
          const reset = await harness.run(RESET_SAMPLE_DATA);
          onStep(reset);
          expect(reset.outcome.status, `${name}: the closing resetSampleData() resolves`).toBe('resolved');
          expect(engine.getConflictAuditLog(), `${name}: the log after the closing resetSampleData()`).toStrictEqual([]);
        }
        if (model.multiMerge) coverage.multiMergeRuns += 1;
      },
    ),
    { numRuns: 200 },
  );

  // Each clause met cases where it is not trivially true, across the run set.
  const report = `Property 15 coverage: ${JSON.stringify(coverage)}`;
  await annotate(report);
  expect(coverage.recordRituals, report).toBeGreaterThan(0);
  expect(coverage.continuedLogs, report).toBeGreaterThan(0);
  expect(coverage.multiMergeRuns, report).toBeGreaterThan(0);
  expect(coverage.recordFreeRitualsOnRecords, report).toBeGreaterThan(0);
  expect(coverage.failedRitualsWithConflictWaiting, report).toBeGreaterThan(0);
  expect(coverage.rejectedResetsOnRecords, report).toBeGreaterThan(0);
  expect(coverage.resetsClearingRecords, report).toBeGreaterThan(0);
  expect(coverage.recordsAfterClearingReset, report).toBeGreaterThan(0);
  expect(coverage.resetFreeSequencesWithRecords, report).toBeGreaterThan(0);
});
