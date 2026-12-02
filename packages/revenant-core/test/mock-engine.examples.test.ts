// Mock_Engine example and edge-case tests (design Testing Strategy, mock-engine.examples.test.ts).
//
// These fixed scenarios complement the property tests: a full offline-then-merge flow in a DOM-free
// Node environment; the design's tie-break walkthrough step by step; the return-the-running-ritual
// rule; the configurable Merge_Ritual_Duration under Vitest fake timers; a throwing listener; a
// rejecting ritual wait; constructor validation; and the content of rejection messages.
// Requirements 11.6, 25.4, 26.3, 28.9, 28.10, 28.12, 29.2, 29.5.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LedgerEntry } from '../src/index';
import { MockRevenantEngine, RevenantEngineError, formatConflictReason } from '../src/index';
import type { CountingListener, CountingTimeSource, ManualDelay } from './support/harness';
import { SCENE_TIME_START, createCountingListener, createCountingTimeSource, createManualDelay } from './support/harness';

// ---------------------------------------------------------------------------
// Test rig and helpers
// ---------------------------------------------------------------------------

/** An engine wired to a counting Time_Source, a manually released ritual wait, and a counting listener. */
interface Rig {
  readonly engine: MockRevenantEngine;
  readonly delay: ManualDelay;
  readonly now: CountingTimeSource;
  readonly listener: CountingListener;
}

/**
 * Builds a rig whose Merge Ritual stays `resurrecting` until the test calls `delay.releaseNext()`
 * (or `rejectNext()`), so these tests never wait on a real timer. The counting listener is
 * subscribed from the start, so `listener.count` is the number of publications so far.
 */
function createRig(): Rig {
  const now = createCountingTimeSource();
  const delay = createManualDelay('manual');
  const engine = new MockRevenantEngine({ now: now.read, delay: delay.wait });
  const listener = createCountingListener(engine);
  listener.subscribe();
  return { engine, delay, now, listener };
}

/** True when a ledger list holds an entry with the given id. */
function hasLedger(entries: readonly LedgerEntry[], id: string): boolean {
  return entries.some((entry) => entry.id === id);
}

/** The ledger entry with the given id, or a thrown error naming the id when it is absent. */
function ledgerById(entries: readonly LedgerEntry[], id: string): LedgerEntry {
  const entry = entries.find((candidate) => candidate.id === id);
  if (entry === undefined) throw new Error(`expected a ledger entry with id ${id} in the snapshot`);
  return entry;
}

/** Awaits a command and returns its rejection reason; throws when the command resolves instead. */
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to reject, but it resolved');
}

/** Asserts the value is a RevenantEngineError and returns it typed, so tests can read code and field. */
function expectEngineError(value: unknown): RevenantEngineError {
  expect(value).toBeInstanceOf(RevenantEngineError);
  if (!(value instanceof RevenantEngineError)) throw new Error('unreachable: not a RevenantEngineError');
  return value;
}

// ---------------------------------------------------------------------------
// Full offline-then-merge flow, in a DOM-free Node environment (Requirement 11.6)
// ---------------------------------------------------------------------------

describe('a full sever, edit, restore, and merge flow', () => {
  it('converges both replicas while window and document are absent (Requirement 11.6)', async () => {
    // The core runtime uses no DOM globals; the Vitest environment is node.
    expect('window' in globalThis).toBe(false);
    expect('document' in globalThis).toBe(false);

    const { engine, delay } = createRig();

    // In_Sync: an append reaches both replicas at once and queues nothing.
    const live = await engine.appendLedgerEntry('device-a', { amount: 42000, type: 'sale', note: 'Teh poci hangat' });
    expect(live.id).toBe('ledger-device-a-16');
    expect(engine.getPendingOpsCount('device-a')).toBe(0);
    expect(engine.getPendingOpsCount('device-b')).toBe(0);
    expect(hasLedger(engine.getSnapshot().peers['device-b'].ledgerEntries, 'ledger-device-a-16')).toBe(true);

    // device-b goes offline; both Peers then work apart.
    await engine.severSignal('device-b');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('undead');

    const offline = await engine.appendLedgerEntry('device-a', { amount: 9000, type: 'expense', note: 'Kantong plastik' });
    expect(offline.id).toBe('ledger-device-a-17');
    await engine.editLedgerMeta('device-b', 'seed-ledger-05', { voided: true });
    expect(engine.getPendingOpsCount('device-a')).toBe(1);
    expect(engine.getPendingOpsCount('device-b')).toBe(1);
    // The partition diverged: device-b has not seen device-a's offline entry, and its void is local.
    expect(hasLedger(engine.getSnapshot().peers['device-b'].ledgerEntries, 'ledger-device-a-17')).toBe(false);
    expect(ledgerById(engine.getSnapshot().peers['device-a'].ledgerEntries, 'seed-ledger-05').voided).toBe(false);

    // Restore the signal and run the Merge Ritual.
    await engine.restoreSignal('device-b');
    const merge = engine.triggerMergeRitual();
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    delay.releaseNext();
    const summary = await merge;

    // The two edits targeted different entities, so the merge is clean.
    expect(summary).toStrictEqual({ mergedOpsCount: { 'device-a': 1, 'device-b': 1 }, conflicts: [] });
    expect(engine.getConflictAuditLog()).toStrictEqual([]);

    const snapshot = engine.getSnapshot();
    const deviceA = snapshot.peers['device-a'];
    const deviceB = snapshot.peers['device-b'];
    // Both replicas converged, both Peers are alive again, and nothing is pending.
    expect(deviceA.ledgerEntries).toStrictEqual(deviceB.ledgerEntries);
    expect(deviceA.checkpoints).toStrictEqual(deviceB.checkpoints);
    expect(deviceA.soulState).toBe('alive');
    expect(deviceB.soulState).toBe('alive');
    expect(deviceA.pendingOpsCount).toBe(0);
    expect(deviceB.pendingOpsCount).toBe(0);
    expect(deviceA.logicalClock).toBe(17);
    expect(deviceB.logicalClock).toBe(17);

    // The offline work is present everywhere, with its creation fields intact.
    expect(ledgerById(deviceB.ledgerEntries, 'ledger-device-a-17')).toMatchObject({
      amount: 9000,
      type: 'expense',
      note: 'Kantong plastik',
      deviceId: 'device-a',
      logicalClock: 17,
      voided: false,
    });
    expect(ledgerById(deviceA.ledgerEntries, 'seed-ledger-05').voided).toBe(true);
    expect(ledgerById(deviceB.ledgerEntries, 'seed-ledger-05').voided).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// The design's tie-break walkthrough, step by step (Requirements 29.2, 29.5)
// ---------------------------------------------------------------------------

describe('the design tie-break walkthrough', () => {
  it('resolves seed-ledger-03 to device-b on equal clocks and logs one record', async () => {
    const { engine, delay, now, listener } = createRig();

    // Both Peers start at clock 15, the highest clock in the Seed_Data.
    expect(engine.getSnapshot().peers['device-a'].logicalClock).toBe(15);
    expect(engine.getSnapshot().peers['device-b'].logicalClock).toBe(15);

    // 1. Sever device-a: it turns undead, one notification.
    await engine.severSignal('device-a');
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('undead');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('alive');
    expect(listener.count).toBe(1);

    // 2. device-a voids seed-ledger-03: its clock becomes 16, one Pending_Op queued on device-a.
    await engine.editLedgerMeta('device-a', 'seed-ledger-03', { voided: true });
    expect(engine.getSnapshot().peers['device-a'].logicalClock).toBe(16);
    expect(engine.getPendingOpsCount('device-a')).toBe(1);
    expect(ledgerById(engine.getSnapshot().peers['device-a'].ledgerEntries, 'seed-ledger-03').voided).toBe(true);
    // device-b has not seen the edit; the engine is Partitioned.
    expect(ledgerById(engine.getSnapshot().peers['device-b'].ledgerEntries, 'seed-ledger-03').voided).toBe(false);
    expect(listener.count).toBe(2);

    // 3. device-b unvoids the same entry while Partitioned: its clock becomes 16, one Pending_Op queued.
    await engine.editLedgerMeta('device-b', 'seed-ledger-03', { voided: false });
    expect(engine.getSnapshot().peers['device-b'].logicalClock).toBe(16);
    expect(engine.getPendingOpsCount('device-b')).toBe(1);
    expect(listener.count).toBe(3);

    // 4. Restore device-a: both alive, one Pending_Op each.
    await engine.restoreSignal('device-a');
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('alive');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('alive');
    expect(engine.getPendingOpsCount('device-a')).toBe(1);
    expect(engine.getPendingOpsCount('device-b')).toBe(1);
    expect(listener.count).toBe(4);

    // 5. Trigger the Merge Ritual: both Peers resurrecting, before any Pending_Op is delivered.
    const merge = engine.triggerMergeRitual();
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('resurrecting');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('resurrecting');
    expect(delay.pendingWaits()).toBe(1);
    expect(listener.count).toBe(5);

    // 6. Complete the ritual: it resolves voided at clocks 16 and 16, tie-break to device-b.
    delay.releaseNext();
    const summary = await merge;
    expect(listener.count).toBe(6);

    expect(summary.mergedOpsCount).toStrictEqual({ 'device-a': 1, 'device-b': 1 });
    expect(summary.conflicts).toHaveLength(1);

    // The only Time_Source call was the ritual's resolvedAt (edits never read the clock).
    expect(now.calls).toBe(1);
    expect(now.values).toStrictEqual([SCENE_TIME_START]);

    const record = summary.conflicts[0];
    if (record === undefined) throw new Error('expected one conflict record');
    expect(record).toStrictEqual({
      id: 'conflict-1',
      entityType: 'ledger-entry',
      entityId: 'seed-ledger-03',
      field: 'voided',
      valueA: true,
      valueB: false,
      clockA: 16,
      clockB: 16,
      winnerDevice: 'device-b',
      winningValue: false,
      policy: 'lww-logical-clock-audit',
      reason: formatConflictReason(16, 16, 'device-b'),
      resolvedAt: SCENE_TIME_START,
    });
    // The reason records that the tie-break rule decided the outcome (Requirement 29.5).
    expect(record.reason).toContain('tie-break');

    // device-b won the tie, so seed-ledger-03 is unvoided in both replicas (Requirement 29.2).
    const snapshot = engine.getSnapshot();
    expect(ledgerById(snapshot.peers['device-a'].ledgerEntries, 'seed-ledger-03').voided).toBe(false);
    expect(ledgerById(snapshot.peers['device-b'].ledgerEntries, 'seed-ledger-03').voided).toBe(false);
    // The replicas converged, the clocks advanced to 16, and the ritual ended.
    expect(snapshot.peers['device-a'].ledgerEntries).toStrictEqual(snapshot.peers['device-b'].ledgerEntries);
    expect(snapshot.peers['device-a'].checkpoints).toStrictEqual(snapshot.peers['device-b'].checkpoints);
    expect(snapshot.peers['device-a'].logicalClock).toBe(16);
    expect(snapshot.peers['device-b'].logicalClock).toBe(16);
    expect(snapshot.peers['device-a'].pendingOpsCount).toBe(0);
    expect(snapshot.peers['device-b'].pendingOpsCount).toBe(0);
    expect(snapshot.mergeRitualInProgress).toBe(false);
    // The record is in the audit log, in creation order.
    expect(engine.getConflictAuditLog()).toStrictEqual(summary.conflicts);
  });
});

// ---------------------------------------------------------------------------
// Concurrent triggerMergeRitual() calls (Requirement 28.10)
// ---------------------------------------------------------------------------

describe('two concurrent triggerMergeRitual() calls', () => {
  it('return the running ritual without starting a second merge', async () => {
    const { engine, delay, now } = createRig();

    // One Pending_Op on device-a: sever, append offline, restore.
    await engine.severSignal('device-a');
    await engine.appendLedgerEntry('device-a', { amount: 18000, type: 'sale', note: 'Lumpia basah' });
    await engine.restoreSignal('device-a');
    expect(engine.getPendingOpsCount('device-a')).toBe(1);

    const first = engine.triggerMergeRitual();
    const second = engine.triggerMergeRitual();
    // The second call returns the first ritual's own Promise, without requesting a second wait.
    expect(second).toBe(first);
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    expect(delay.pendingWaits()).toBe(1);
    expect(delay.requested).toHaveLength(1);

    delay.releaseNext();
    const [summaryA, summaryB] = await Promise.all([first, second]);
    // Both calls resolve with the same summary.
    expect(summaryB).toBe(summaryA);
    expect(summaryA).toStrictEqual({ mergedOpsCount: { 'device-a': 1, 'device-b': 0 }, conflicts: [] });
    // Exactly one merge ran: the append's createdAt plus one ritual resolvedAt.
    expect(now.calls).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Configurable Merge_Ritual_Duration under fake timers (Requirement 28.12)
// ---------------------------------------------------------------------------

describe('the Merge_Ritual_Duration with the default timer-based wait', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('completes a duration of 0 only once the timers run', async () => {
    const engine = new MockRevenantEngine({ mergeRitualDurationMs: 0 });
    const ritual = engine.triggerMergeRitual();
    let settled = false;
    void ritual.then(() => {
      settled = true;
    });

    // The ritual holds both Peers resurrecting until a timer fires, even at duration 0.
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('resurrecting');
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(0);
    const summary = await ritual;

    expect(settled).toBe(true);
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(false);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('alive');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('alive');
    expect(summary).toStrictEqual({ mergedOpsCount: { 'device-a': 0, 'device-b': 0 }, conflicts: [] });
  });

  it('is still resurrecting at 49 ms and completes at 50 ms', async () => {
    const engine = new MockRevenantEngine({ mergeRitualDurationMs: 50 });
    const ritual = engine.triggerMergeRitual();
    let settled = false;
    void ritual.then(() => {
      settled = true;
    });

    await vi.advanceTimersByTimeAsync(49);
    // One millisecond short of the duration: the ritual is unresolved and still resurrecting.
    expect(settled).toBe(false);
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('resurrecting');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('resurrecting');

    await vi.advanceTimersByTimeAsync(1);
    const summary = await ritual;

    // At the full duration the ritual completes.
    expect(settled).toBe(true);
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(false);
    expect(summary).toStrictEqual({ mergedOpsCount: { 'device-a': 0, 'device-b': 0 }, conflicts: [] });
  });
});

// ---------------------------------------------------------------------------
// A throwing listener (design Error Handling: engine runtime faults)
// ---------------------------------------------------------------------------

describe('a listener that throws', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('neither blocks other listeners nor rejects the command, and re-throws through queueMicrotask', async () => {
    const engine = new MockRevenantEngine();
    const firstListener = vi.fn();
    const lastListener = vi.fn();
    const boom = new Error('listener failed');
    engine.subscribe(firstListener);
    engine.subscribe(() => {
      throw boom;
    });
    engine.subscribe(lastListener);

    // Intercept the re-throw so it does not surface as an unhandled error and fail the run.
    const microtasks = vi.fn();
    vi.stubGlobal('queueMicrotask', microtasks);

    // The command publishes once and resolves normally despite the middle listener throwing.
    await expect(engine.severSignal('device-a')).resolves.toBeUndefined();
    expect(firstListener).toHaveBeenCalledTimes(1);
    expect(lastListener).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('undead');

    // The engine handed the error to queueMicrotask, whose callback re-throws that same error.
    expect(microtasks).toHaveBeenCalledTimes(1);
    const rethrow: unknown = microtasks.mock.calls[0]?.[0];
    if (typeof rethrow !== 'function') throw new Error('queueMicrotask was not called with a callback');
    let thrown: unknown;
    try {
      (rethrow as () => void)();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(boom);
  });
});

// ---------------------------------------------------------------------------
// A rejecting ritual wait (design Error Handling: engine runtime faults)
// ---------------------------------------------------------------------------

describe('a Merge Ritual whose wait rejects', () => {
  it('ends the ritual without merging and keeps both queues', async () => {
    const { engine, delay, now, listener } = createRig();

    await engine.severSignal('device-a');
    await engine.appendLedgerEntry('device-a', { amount: 15000, type: 'sale', note: 'Bakso kuah' });
    await engine.restoreSignal('device-a');
    expect(engine.getPendingOpsCount('device-a')).toBe(1);

    const notificationsBeforeTrigger = listener.count;
    const merge = engine.triggerMergeRitual();
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    // One publication so far: both Peers resurrecting.
    expect(listener.count).toBe(notificationsBeforeTrigger + 1);
    expect(delay.pendingWaits()).toBe(1);

    const settled = merge.then(
      () => ({ ok: true as const }),
      (error: unknown) => ({ ok: false as const, error }),
    );
    const boom = new Error('signal collapsed mid-ritual');
    delay.rejectNext(boom);
    const outcome = await settled;

    // The ritual's Promise rejects with the wait's own error.
    expect(outcome).toStrictEqual({ ok: false, error: boom });

    const snapshot = engine.getSnapshot();
    // Both Peers return to alive and the ritual is over.
    expect(snapshot.mergeRitualInProgress).toBe(false);
    expect(snapshot.peers['device-a'].soulState).toBe('alive');
    expect(snapshot.peers['device-b'].soulState).toBe('alive');
    // The queues are kept, so nothing merged.
    expect(engine.getPendingOpsCount('device-a')).toBe(1);
    expect(engine.getPendingOpsCount('device-b')).toBe(0);
    // device-b never received device-a's entry, so the replicas stay divergent.
    expect(hasLedger(snapshot.peers['device-a'].ledgerEntries, 'ledger-device-a-16')).toBe(true);
    expect(hasLedger(snapshot.peers['device-b'].ledgerEntries, 'ledger-device-a-16')).toBe(false);
    expect(engine.getConflictAuditLog()).toStrictEqual([]);
    // Exactly one further publication (back to alive) followed the resurrecting one.
    expect(listener.count).toBe(notificationsBeforeTrigger + 2);
    // The failed ritual read no completion time: only the append's createdAt was taken.
    expect(now.calls).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Constructor configuration (design Error Handling: invalid configuration)
// ---------------------------------------------------------------------------

describe('the MockRevenantEngine constructor', () => {
  it('throws RangeError for a duration that is negative or not finite', () => {
    expect(() => new MockRevenantEngine({ mergeRitualDurationMs: -1 })).toThrow(RangeError);
    expect(() => new MockRevenantEngine({ mergeRitualDurationMs: Number.NaN })).toThrow(RangeError);
    expect(() => new MockRevenantEngine({ mergeRitualDurationMs: Number.POSITIVE_INFINITY })).toThrow(RangeError);
  });

  it('accepts a duration of 0 and an unset duration (Requirement 28.12)', () => {
    expect(() => new MockRevenantEngine({ mergeRitualDurationMs: 0 })).not.toThrow();
    expect(() => new MockRevenantEngine({ mergeRitualDurationMs: undefined })).not.toThrow();
    expect(() => new MockRevenantEngine({})).not.toThrow();
    expect(() => new MockRevenantEngine()).not.toThrow();
  });

  it('throws TypeError for a now or delay that is not a function', () => {
    expect(() => new MockRevenantEngine({ now: 123 as unknown as () => number })).toThrow(TypeError);
    expect(() => new MockRevenantEngine({ delay: 'soon' as unknown as (ms: number) => Promise<void> })).toThrow(TypeError);
  });
});

// ---------------------------------------------------------------------------
// Rejection message content (Requirements 25.4, 26.3, 28.9)
// ---------------------------------------------------------------------------

describe('rejection messages', () => {
  it('name the amount field for a bad appendLedgerEntry amount (Requirement 25.4)', async () => {
    const engine = new MockRevenantEngine();
    const before = engine.getSnapshot();
    const error = expectEngineError(
      await rejectionOf(engine.appendLedgerEntry('device-a', { amount: -5, type: 'sale', note: 'x' })),
    );
    expect(error.code).toBe('INVALID_INPUT');
    expect(error.field).toBe('amount');
    expect(error.message).toBe('appendLedgerEntry: amount must be a positive safe integer of Rupiah; received -5.');
    // A rejected call leaves state unchanged and publishes nothing.
    expect(engine.getSnapshot()).toBe(before);
  });

  it('name the entryId for a missing editLedgerMeta target (Requirement 26.3)', async () => {
    const engine = new MockRevenantEngine();
    const before = engine.getSnapshot();
    const error = expectEngineError(
      await rejectionOf(engine.editLedgerMeta('device-a', 'ledger-device-a-16', { voided: true })),
    );
    expect(error.code).toBe('NOT_FOUND');
    expect(error.field).toBe('entryId');
    expect(error.message).toBe('editLedgerMeta: no ledger entry with entryId "ledger-device-a-16" in the device-a replica.');
    expect(engine.getSnapshot()).toBe(before);
  });

  it('name each undead Peer when a ritual is triggered offline (Requirement 28.9)', async () => {
    const engine = new MockRevenantEngine();
    await engine.severSignal('device-a');
    await engine.severSignal('device-b');
    const before = engine.getSnapshot();

    const error = expectEngineError(await rejectionOf(engine.triggerMergeRitual()));
    expect(error.code).toBe('PEER_UNDEAD');
    expect(error.field).toBeUndefined();
    expect(error.message).toBe(
      'triggerMergeRitual: device-a and device-b are undead; restore their signals before the Merge Ritual.',
    );
    // The call changed nothing: same snapshot reference, both Peers still undead.
    expect(engine.getSnapshot()).toBe(before);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('undead');
    expect(engine.getSnapshot().peers['device-b'].soulState).toBe('undead');
  });

  it('name the single undead Peer and its signal in the singular', async () => {
    const engine = new MockRevenantEngine();
    await engine.severSignal('device-a');

    const error = expectEngineError(await rejectionOf(engine.triggerMergeRitual()));
    expect(error.code).toBe('PEER_UNDEAD');
    expect(error.message).toBe('triggerMergeRitual: device-a is undead; restore its signal before the Merge Ritual.');
  });
});
