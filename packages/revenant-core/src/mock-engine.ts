// Mock_Engine (design C11): a fully in-memory RevenantEngine that simulates two Peers. Each Peer
// holds one Replica. While the Peers are Partitioned, every accepted Mutation is applied to the
// acting Replica and queued as one Pending_Op; the Merge Ritual delivers both queues and resolves
// Conflicts through the shared Conflict_Resolver. Every object the engine hands out is frozen.
// Wall-clock time comes only from the injected Time_Source and the ritual wait only from the
// injected delay, so identical calls give identical snapshots and tests need no real timers.
// The replica state types, seed state, snapshot builder, and merge planner live in
// replica-model.ts, shared with the Yjs engine.
// Runtime: ECMAScript built-ins plus setTimeout and queueMicrotask only.

import type {
  CheckpointPatch,
  ConflictResolutionRecord,
  DevicePeerId,
  EngineListener,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  LedgerMetaPatch,
  MergeRitualSummary,
  NewLedgerEntryInput,
  PatrolCheckpoint,
  RevenantEngine,
  Unsubscribe,
} from './contracts';
import { RevenantEngineError } from './errors';
import {
  assertPeer,
  formatValue,
  validateCheckpointPatch,
  validateEntityId,
  validateLedgerMetaPatch,
  validateNewLedgerEntryInput,
} from './validation';
import {
  DEFAULT_MERGE_RITUAL_DURATION_MS,
  EMPTY_AUDIT_LOG,
  PEERS,
  buildSnapshot,
  ledgerEntry,
  otherPeerOf,
  patrolCheckpoint,
  planMerge,
  readSystemClock,
  seedPeerStates,
  waitWithTimer,
} from './replica-model';
import type { PeerState, PeerStates, PendingOp, Signal } from './replica-model';

export interface MockEngineConfig {
  /** Milliseconds both Peers stay resurrecting during a Merge Ritual. Default 1500. Finite and at least 0. */
  readonly mergeRitualDurationMs?: number;
  /** Time_Source: epoch milliseconds. Default () => Date.now(). Must return finite numbers. */
  readonly now?: () => EpochMillis;
  /** Waits for the ritual duration. Default: a setTimeout-based wait. Tests inject a controllable wait. */
  readonly delay?: (ms: number) => Promise<void>;
}

interface Ritual {
  /** Settles when the ritual ends; repeated triggerMergeRitual() calls return this same Promise. */
  readonly result: Promise<MergeRitualSummary>;
}

/** The token of one listener registration. An unsubscribe function removes only its own registration. */
type Registration = Readonly<Record<string, never>>;

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export class MockRevenantEngine implements RevenantEngine {
  readonly #mergeRitualDurationMs: number;
  readonly #now: () => EpochMillis;
  readonly #delay: (ms: number) => Promise<void>;
  /** Registered listeners in registration order. */
  readonly #listeners: Map<EngineListener, Registration>;
  #peers: PeerStates;
  #ritual: Ritual | null;
  /** Frozen; replaced, never mutated, when a ritual adds records. */
  #auditLog: readonly ConflictResolutionRecord[];
  /** Cached frozen snapshot; replaced by every publication. */
  #snapshot: EngineSnapshot;

  constructor(config?: MockEngineConfig) {
    // An option set to undefined counts as absent. The checks run before any state exists.
    const durationMs = config?.mergeRitualDurationMs;
    const now = config?.now;
    const delay = config?.delay;
    if (durationMs !== undefined && !(Number.isFinite(durationMs) && durationMs >= 0)) {
      throw new RangeError(
        'MockRevenantEngine: mergeRitualDurationMs must be a finite number of milliseconds, 0 or more; ' +
          `received ${formatValue(durationMs)}.`,
      );
    }
    if (now !== undefined && typeof now !== 'function') {
      throw new TypeError(
        'MockRevenantEngine: now must be a function that returns epoch milliseconds; ' +
          `received ${formatValue(now)}.`,
      );
    }
    if (delay !== undefined && typeof delay !== 'function') {
      throw new TypeError(
        `MockRevenantEngine: delay must be a function that returns a Promise; received ${formatValue(delay)}.`,
      );
    }
    this.#mergeRitualDurationMs = durationMs ?? DEFAULT_MERGE_RITUAL_DURATION_MS;
    this.#now = now ?? readSystemClock;
    this.#delay = delay ?? waitWithTimer;
    this.#listeners = new Map();
    this.#peers = seedPeerStates();
    this.#ritual = null;
    this.#auditLog = EMPTY_AUDIT_LOG;
    this.#snapshot = buildSnapshot(this.#peers, false, this.#auditLog);
  }

  subscribe(listener: EngineListener): Unsubscribe {
    if (typeof listener !== 'function') {
      throw new TypeError(`subscribe: listener must be a function; received ${formatValue(listener)}.`);
    }
    // Subscribing a registered listener changes nothing; both unsubscribe functions remove it.
    let registration = this.#listeners.get(listener);
    if (registration === undefined) {
      registration = Object.freeze({});
      this.#listeners.set(listener, registration);
    }
    const token = registration;
    return () => {
      if (this.#listeners.get(listener) === token) this.#listeners.delete(listener);
    };
  }

  getSnapshot(): EngineSnapshot {
    return this.#snapshot;
  }

  async severSignal(peer: DevicePeerId): Promise<void> {
    this.#setSignal('severSignal', peer, 'off');
  }

  async restoreSignal(peer: DevicePeerId): Promise<void> {
    // Pending_Ops stay queued: live delivery resumes only after the next Merge Ritual (DD-9).
    this.#setSignal('restoreSignal', peer, 'on');
  }

  // Not `async`: a call during a ritual returns that ritual's own Promise (Requirement 28.10).
  triggerMergeRitual(): Promise<MergeRitualSummary> {
    const running = this.#ritual;
    if (running !== null) return running.result;
    const undead = PEERS.filter((peer) => this.#peers[peer].signal === 'off');
    if (undead.length > 0) {
      const subject = undead.length === 1 ? `${undead.join('')} is` : `${undead.join(' and ')} are`;
      const object = undead.length === 1 ? 'its signal' : 'their signals';
      return Promise.reject(
        new RevenantEngineError(
          'PEER_UNDEAD',
          `triggerMergeRitual: ${subject} undead; restore ${object} before the Merge Ritual.`,
        ),
      );
    }
    return this.#startRitual();
  }

  async appendLedgerEntry(peer: DevicePeerId, input: NewLedgerEntryInput): Promise<LedgerEntry> {
    assertPeer(peer, 'appendLedgerEntry');
    const { amount, type, note } = validateNewLedgerEntryInput(input);
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    const createdAt = this.#now();
    const entry = ledgerEntry({
      id: `ledger-${peer}-${clock}`,
      amount,
      type,
      note,
      deviceId: peer,
      logicalClock: clock,
      createdAt,
      voided: false,
    });
    this.#commitMutation(peer, inSync, { kind: 'append-ledger-entry', peer, clock, entry }, (replica) => {
      replica.ledger.set(entry.id, entry);
    });
    return entry;
  }

  async editLedgerMeta(peer: DevicePeerId, entryId: string, patch: LedgerMetaPatch): Promise<LedgerEntry> {
    const method = 'editLedgerMeta';
    assertPeer(peer, method);
    const id = validateEntityId(entryId, 'entryId', method);
    const validPatch = validateLedgerMetaPatch(patch);
    const current = this.#peers[peer].ledger.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no ledger entry with entryId ${formatValue(id)} in the ${peer} replica.`,
        'entryId',
      );
    }
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    // The entry keeps its creation fields, including logicalClock; the edit's clock travels in the op.
    const entry = ledgerEntry({ ...current, ...validPatch });
    const op: PendingOp = { kind: 'edit-ledger-meta', peer, clock, entryId: id, patch: validPatch };
    this.#commitMutation(peer, inSync, op, (replica) => {
      replica.ledger.set(id, entry);
    });
    return entry;
  }

  async updateCheckpoint(peer: DevicePeerId, postId: string, patch: CheckpointPatch): Promise<PatrolCheckpoint> {
    const method = 'updateCheckpoint';
    assertPeer(peer, method);
    const id = validateEntityId(postId, 'postId', method);
    const validPatch = validateCheckpointPatch(patch);
    const current = this.#peers[peer].checkpoints.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no patrol checkpoint with postId ${formatValue(id)} in the ${peer} replica.`,
        'postId',
      );
    }
    const inSync = this.#isInSync();
    const clock = this.#peers[peer].clock + 1;
    const updatedAt = this.#now();
    const checkpoint = patrolCheckpoint({
      ...current,
      ...validPatch,
      deviceId: peer,
      logicalClock: clock,
      updatedAt,
    });
    const op: PendingOp = { kind: 'update-checkpoint', peer, clock, postId: id, patch: validPatch, at: updatedAt };
    this.#commitMutation(peer, inSync, op, (replica) => {
      replica.checkpoints.set(id, checkpoint);
    });
    return checkpoint;
  }

  getPendingOpsCount(peer: DevicePeerId): number {
    assertPeer(peer, 'getPendingOpsCount');
    return this.#peers[peer].pending.length;
  }

  getConflictAuditLog(): readonly ConflictResolutionRecord[] {
    return this.#snapshot.conflictAuditLog;
  }

  async resetSampleData(): Promise<void> {
    this.#assertNoRitual('resetSampleData');
    // The construction state; listeners stay registered.
    this.#peers = seedPeerStates();
    this.#auditLog = EMPTY_AUDIT_LOG;
    this.#publish();
  }

  // --- Commands -------------------------------------------------------------------------------

  #setSignal(method: 'severSignal' | 'restoreSignal', peer: DevicePeerId, signal: Signal): void {
    assertPeer(peer, method);
    this.#assertNoRitual(method);
    const state = this.#peers[peer];
    // Severing an undead Peer or restoring an alive one changes nothing and publishes nothing.
    if (state.signal === signal) return;
    state.signal = signal;
    this.#publish();
  }

  #assertNoRitual(method: 'severSignal' | 'restoreSignal' | 'resetSampleData'): void {
    if (this.#ritual !== null) {
      throw new RevenantEngineError(
        'MERGE_RITUAL_IN_PROGRESS',
        `${method}: a Merge Ritual is in progress; wait for it to finish.`,
      );
    }
  }

  /** In_Sync: no ritual, both signals on, and both queues empty (design Engine runtime model). */
  #isInSync(): boolean {
    return (
      this.#ritual === null &&
      PEERS.every((peer) => this.#peers[peer].signal === 'on' && this.#peers[peer].pending.length === 0)
    );
  }

  /**
   * The commit of the mutation pipeline. Every check has passed, and no step here can fail. `inSync`
   * was read before the change; `put` writes the new entity into one Replica.
   */
  #commitMutation(peer: DevicePeerId, inSync: boolean, op: PendingOp, put: (replica: PeerState) => void): void {
    const actor = this.#peers[peer];
    actor.clock = op.clock;
    put(actor);
    if (inSync) {
      const other = this.#peers[otherPeerOf(peer)];
      put(other);
      other.clock = Math.max(other.clock, op.clock);
    } else {
      // Exactly one Pending_Op per accepted Mutation, whatever the size of its patch.
      actor.pending.push(op);
    }
    this.#publish();
  }

  // --- Merge Ritual ---------------------------------------------------------------------------

  #startRitual(): Promise<MergeRitualSummary> {
    let resolveResult: (summary: MergeRitualSummary) => void = () => {};
    let rejectResult: (reason: unknown) => void = () => {};
    const result = new Promise<MergeRitualSummary>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    // The ritual exists before the publication, so a listener that triggers again gets this result.
    this.#ritual = { result };
    // Both Peers resurrecting, before any Pending_Op is delivered (Requirement 28.1).
    this.#publish();
    const fail = (reason: unknown): void => {
      this.#endRitualWithoutMerge();
      rejectResult(reason);
    };
    let wait: Promise<void>;
    try {
      // Called synchronously, so a timer-based wait starts with the call.
      wait = Promise.resolve(this.#delay(this.#mergeRitualDurationMs));
    } catch (error) {
      fail(error);
      return result;
    }
    wait.then(() => {
      let summary: MergeRitualSummary;
      try {
        summary = this.#completeRitual();
      } catch (error) {
        // Only the Time_Source can throw here, before the merge changes anything.
        fail(error);
        return;
      }
      resolveResult(summary);
    }, fail);
    return result;
  }

  /**
   * completeRitual steps 1 to 6 (design C11). It throws only when the Time_Source throws, and then
   * it has changed nothing.
   */
  #completeRitual(): MergeRitualSummary {
    // One Time_Source call per completed ritual, even when it finds no Conflict.
    const resolvedAt = this.#now();
    const merge = planMerge(this.#peers, this.#auditLog.length, resolvedAt);
    // Step 5: commit.
    for (const peer of PEERS) {
      const state = this.#peers[peer];
      state.ledger = merge.ledgers[peer];
      state.checkpoints = merge.checkpoints[peer];
      state.clock = merge.clock;
      state.pending = [];
    }
    if (merge.summary.conflicts.length > 0) {
      this.#auditLog = Object.freeze([...this.#auditLog, ...merge.summary.conflicts]);
    }
    this.#ritual = null;
    // Step 6.
    this.#publish();
    return merge.summary;
  }

  /** Ends a failed ritual: both Peers alive, queues kept, one publication. The engine never stays resurrecting. */
  #endRitualWithoutMerge(): void {
    this.#ritual = null;
    this.#publish();
  }

  // --- Publication ----------------------------------------------------------------------------

  #publish(): void {
    this.#snapshot = buildSnapshot(this.#peers, this.#ritual !== null, this.#auditLog);
    // Each listener registered when the notification starts is called once, unless its registration
    // ends before its turn. A listener registered meanwhile waits for the next publication.
    for (const [listener, registration] of [...this.#listeners]) {
      if (this.#listeners.get(listener) !== registration) continue;
      try {
        listener();
      } catch (error) {
        // A throwing listener neither stops the others nor fails the command; the error still surfaces.
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }
}
