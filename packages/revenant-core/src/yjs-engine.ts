// Yjs_Engine (Phase 4): a RevenantEngine whose two Peers are real Yjs documents. Each Peer's Y.Doc
// holds its Replica (ledger, checkpoints), its Logical_Clock, its Pending_Ops, and the Conflict_Audit_Log
// entries, so the document is everything a Peer needs after a reload. The behavior is the
// Mock_Engine's: the same validation, errors, command pipeline, Merge Ritual, ordering, and frozen
// snapshots, built from the shared replica model (replica-model.ts) and the shared Conflict_Resolver.
//
// - Persistence: with a `namespace`, each document is backed by y-indexeddb (one database per Peer)
//   when `indexedDB` exists. Without it the engine runs in memory. Seed_Data is loaded only after the
//   stored updates were applied, so a returning session never writes the seed over saved edits.
// - Cross-tab sync: with a `namespace`, document updates travel over a BroadcastChannel, so another
//   tab of the same app follows live. A Peer whose signal is severed neither sends nor hears updates;
//   its writes still reach IndexedDB, and restoring the signal swaps full states with the other tabs.
// - Replication between the two documents is real Yjs: In_Sync mutations travel as the state-vector
//   diff of the acting document, and the Merge Ritual writes the merge result into both documents and
//   then exchanges Y.encodeStateAsUpdate / Y.applyUpdate in both directions, so they converge.
// Signals, the ritual flag, and listeners are per tab and never stored.
// Runtime: ECMAScript built-ins plus setTimeout, clearTimeout, and queueMicrotask. `indexedDB` and
// `BroadcastChannel` are looked up on globalThis, so the engine also runs where they do not exist.

import { IndexeddbPersistence } from 'y-indexeddb';
import * as Y from 'yjs';

import type {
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
  CheckpointPatch,
  Unsubscribe,
} from './contracts';
import { RevenantEngineError } from './errors';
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
import type { MergePlan, PeerState, PeerStates, PendingOp, Signal } from './replica-model';
import { SEED_LEDGER_ENTRIES, SEED_LOGICAL_CLOCK, SEED_PATROL_CHECKPOINTS } from './seed-data';
import {
  EDITABLE_FIELD_GUARDS,
  assertPeer,
  formatValue,
  validateCheckpointPatch,
  validateEntityId,
  validateLedgerMetaPatch,
  validateNewLedgerEntryInput,
} from './validation';

/** What the engine needs from a document store: a promise for the stored updates, and a way to stop. */
export interface DocPersistence {
  /** Settles once the stored updates are applied to the document. */
  readonly whenSynced: Promise<unknown>;
  destroy(): unknown;
}
export type PersistenceFactory = (name: string, doc: Y.Doc) => DocPersistence;

/** The part of BroadcastChannel the engine uses. */
export interface TabChannel {
  postMessage(message: unknown): void;
  close(): void;
  onmessage: ((event: { readonly data: unknown }) => void) | null;
}
export type TabChannelFactory = (name: string) => TabChannel;

export interface YjsEngineConfig {
  /**
   * Names the app's stored data and its tab channel, such as "peti-kas". Without it the engine keeps
   * everything in memory and talks to no other tab.
   */
  readonly namespace?: string;
  /** Milliseconds both Peers stay resurrecting during a Merge Ritual. Default 1500. Finite and at least 0. */
  readonly mergeRitualDurationMs?: number;
  /** Time_Source: epoch milliseconds. Default () => Date.now(). Must return finite numbers. */
  readonly now?: () => EpochMillis;
  /** Waits for the ritual duration. Default: a setTimeout-based wait. Tests inject a controllable wait. */
  readonly delay?: (ms: number) => Promise<void>;
  /** Default: y-indexeddb when `indexedDB` exists, else none. `false` keeps the documents in memory. */
  readonly persistence?: PersistenceFactory | false;
  /** Default: the global BroadcastChannel when it exists. `false` turns cross-tab sync off. */
  readonly channel?: TabChannelFactory | false;
}

/** Marks updates the engine wrote itself; the document 'update' event passes it as `origin`. */
const LOCAL_ORIGIN = 'revenant:local';
/** Marks updates copied from the other document of the same engine. */
const REPLICATION_ORIGIN = 'revenant:replication';
/** Marks updates that arrived from another tab. They are never sent back. */
const REMOTE_ORIGIN = 'revenant:remote';

/** How long the engine waits for stored updates before it runs in memory. */
const HYDRATION_TIMEOUT_MS = 5000;

/** One document per Peer, with its root types. */
interface PeerDoc {
  readonly doc: Y.Doc;
  /** Ledger entry id to entry (plain JSON). */
  readonly ledger: Y.Map<unknown>;
  /** Checkpoint id to checkpoint (plain JSON). */
  readonly checkpoints: Y.Map<unknown>;
  /** `clock`: this Peer's Logical_Clock. `seeded`: true once the Seed_Data was loaded. */
  readonly meta: Y.Map<unknown>;
  /** This Peer's Pending_Ops in acceptance order. */
  readonly pending: Y.Array<unknown>;
  /** Conflict record id to record. */
  readonly audit: Y.Map<unknown>;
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

export class YjsRevenantEngine implements RevenantEngine {
  readonly #mergeRitualDurationMs: number;
  readonly #now: () => EpochMillis;
  readonly #delay: (ms: number) => Promise<void>;
  /** True when the engine can share a store with other tabs, so entry ids carry a per-document suffix. */
  readonly #sharedStore: boolean;
  readonly #docs: { readonly [P in DevicePeerId]: PeerDoc };
  readonly #channel: TabChannel | undefined;
  readonly #providers: readonly DocPersistence[];
  /** Registered listeners in registration order. */
  readonly #listeners: Map<EngineListener, Registration>;
  /** Per tab and never stored: on while alive, off while undead. */
  readonly #signals: Record<DevicePeerId, Signal>;
  readonly #whenHydrated: Promise<void>;
  #hydrated: boolean;
  #disposed: boolean;
  /** Both Peers as read from their documents; dropped by every document update and signal change. */
  #states: PeerStates | null;
  #ritual: Ritual | null;
  /** Frozen; replaced, never mutated, when the stored records change. */
  #auditLog: readonly ConflictResolutionRecord[];
  /** Cached frozen snapshot; replaced by every publication. */
  #snapshot: EngineSnapshot;
  #publishQueued: boolean;

  constructor(config?: YjsEngineConfig) {
    // An option set to undefined counts as absent. The checks run before any state exists.
    const durationMs = config?.mergeRitualDurationMs;
    const now = config?.now;
    const delay = config?.delay;
    const namespace = config?.namespace;
    if (durationMs !== undefined && !(Number.isFinite(durationMs) && durationMs >= 0)) {
      throw new RangeError(
        'YjsRevenantEngine: mergeRitualDurationMs must be a finite number of milliseconds, 0 or more; ' +
          `received ${formatValue(durationMs)}.`,
      );
    }
    if (now !== undefined && typeof now !== 'function') {
      throw new TypeError(
        'YjsRevenantEngine: now must be a function that returns epoch milliseconds; ' +
          `received ${formatValue(now)}.`,
      );
    }
    if (delay !== undefined && typeof delay !== 'function') {
      throw new TypeError(
        `YjsRevenantEngine: delay must be a function that returns a Promise; received ${formatValue(delay)}.`,
      );
    }
    if (namespace !== undefined && (typeof namespace !== 'string' || namespace === '')) {
      throw new TypeError(
        `YjsRevenantEngine: namespace must be a non-empty string; received ${formatValue(namespace)}.`,
      );
    }
    this.#mergeRitualDurationMs = durationMs ?? DEFAULT_MERGE_RITUAL_DURATION_MS;
    this.#now = now ?? readSystemClock;
    this.#delay = delay ?? waitWithTimer;
    this.#sharedStore = namespace !== undefined;
    this.#docs = { 'device-a': peerDocOf(new Y.Doc()), 'device-b': peerDocOf(new Y.Doc()) };
    this.#listeners = new Map();
    this.#signals = { 'device-a': 'on', 'device-b': 'on' };
    this.#disposed = false;
    this.#states = null;
    this.#ritual = null;
    this.#auditLog = EMPTY_AUDIT_LOG;
    this.#publishQueued = false;
    // Until the documents are loaded the snapshot is the Seed_Data scene, as in a new Mock_Engine.
    this.#snapshot = buildSnapshot(seedPeerStates(), false, this.#auditLog);
    for (const peer of PEERS) {
      this.#docs[peer].doc.on('update', (update: Uint8Array, origin: unknown) => {
        this.#onDocumentUpdate(peer, update, origin);
      });
    }

    const channelFactory = namespace === undefined ? undefined : channelFactoryOf(config?.channel);
    this.#channel = channelFactory === undefined ? undefined : channelFactory(`revenant:${namespace}`);
    if (this.#channel !== undefined) {
      this.#channel.onmessage = (event) => {
        this.#onTabMessage(event.data);
      };
    }

    const persistenceFactory = namespace === undefined ? undefined : persistenceFactoryOf(config?.persistence);
    if (persistenceFactory === undefined) {
      this.#providers = [];
      this.#hydrated = true;
      this.#whenHydrated = Promise.resolve();
      this.#seedUnseeded();
      this.#announce();
      this.#snapshot = this.#buildSnapshot();
    } else {
      this.#providers = PEERS.map((peer) => persistenceFactory(`revenant:${namespace}:${peer}`, this.#docs[peer].doc));
      this.#hydrated = false;
      this.#whenHydrated = hydrationOf(this.#providers).then(() => {
        this.#seedUnseeded();
        this.#hydrated = true;
        this.#announce();
        this.#publish();
      });
    }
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
    assertPeer(peer, 'severSignal');
    if (!this.#hydrated) await this.#whenHydrated;
    this.#setSignal('severSignal', peer, 'off');
  }

  async restoreSignal(peer: DevicePeerId): Promise<void> {
    assertPeer(peer, 'restoreSignal');
    if (!this.#hydrated) await this.#whenHydrated;
    // Pending_Ops stay queued: live delivery between the Peers resumes only after the next Merge Ritual.
    this.#setSignal('restoreSignal', peer, 'on');
  }

  // Not `async`: a call during a ritual returns that ritual's own Promise.
  triggerMergeRitual(): Promise<MergeRitualSummary> {
    const running = this.#ritual;
    if (running !== null) return running.result;
    if (!this.#hydrated) return this.#whenHydrated.then(() => this.triggerMergeRitual());
    const undead = PEERS.filter((peer) => this.#signals[peer] === 'off');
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
    if (!this.#hydrated) await this.#whenHydrated;
    const states = this.#state();
    const inSync = this.#isInSync(states);
    const clock = states[peer].clock + 1;
    const createdAt = this.#now();
    const entry = ledgerEntry({
      id: this.#entryId(peer, clock),
      amount,
      type,
      note,
      deviceId: peer,
      logicalClock: clock,
      createdAt,
      voided: false,
    });
    this.#commit(peer, inSync, { kind: 'append-ledger-entry', peer, clock, entry }, (target) => {
      target.ledger.set(entry.id, { ...entry });
    });
    return entry;
  }

  async editLedgerMeta(peer: DevicePeerId, entryId: string, patch: LedgerMetaPatch): Promise<LedgerEntry> {
    const method = 'editLedgerMeta';
    assertPeer(peer, method);
    const id = validateEntityId(entryId, 'entryId', method);
    const validPatch = validateLedgerMetaPatch(patch);
    if (!this.#hydrated) await this.#whenHydrated;
    const states = this.#state();
    const current = states[peer].ledger.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no ledger entry with entryId ${formatValue(id)} in the ${peer} replica.`,
        'entryId',
      );
    }
    const inSync = this.#isInSync(states);
    const clock = states[peer].clock + 1;
    // The entry keeps its creation fields, including logicalClock; the edit's clock travels in the op.
    const entry = ledgerEntry({ ...current, ...validPatch });
    const op: PendingOp = { kind: 'edit-ledger-meta', peer, clock, entryId: id, patch: validPatch };
    this.#commit(peer, inSync, op, (target) => {
      target.ledger.set(id, { ...entry });
    });
    return entry;
  }

  async updateCheckpoint(peer: DevicePeerId, postId: string, patch: CheckpointPatch): Promise<PatrolCheckpoint> {
    const method = 'updateCheckpoint';
    assertPeer(peer, method);
    const id = validateEntityId(postId, 'postId', method);
    const validPatch = validateCheckpointPatch(patch);
    if (!this.#hydrated) await this.#whenHydrated;
    const states = this.#state();
    const current = states[peer].checkpoints.get(id);
    if (current === undefined) {
      throw new RevenantEngineError(
        'NOT_FOUND',
        `${method}: no patrol checkpoint with postId ${formatValue(id)} in the ${peer} replica.`,
        'postId',
      );
    }
    const inSync = this.#isInSync(states);
    const clock = states[peer].clock + 1;
    const updatedAt = this.#now();
    const checkpoint = patrolCheckpoint({
      ...current,
      ...validPatch,
      deviceId: peer,
      logicalClock: clock,
      updatedAt,
    });
    const op: PendingOp = { kind: 'update-checkpoint', peer, clock, postId: id, patch: validPatch, at: updatedAt };
    this.#commit(peer, inSync, op, (target) => {
      target.checkpoints.set(id, { ...checkpoint });
    });
    return checkpoint;
  }

  getPendingOpsCount(peer: DevicePeerId): number {
    assertPeer(peer, 'getPendingOpsCount');
    return this.#state()[peer].pending.length;
  }

  getConflictAuditLog(): readonly ConflictResolutionRecord[] {
    return this.#snapshot.conflictAuditLog;
  }

  async resetSampleData(): Promise<void> {
    if (!this.#hydrated) await this.#whenHydrated;
    this.#assertNoRitual('resetSampleData');
    // The construction state, signals included. Signals go up first so the new state reaches other tabs.
    for (const peer of PEERS) this.#signals[peer] = 'on';
    this.#states = null;
    this.#loadSeed();
    this.#publish();
  }

  /** Stops the tab channel and the stores and destroys both documents. The engine is inert afterwards. */
  async dispose(): Promise<void> {
    if (this.#disposed) return;
    this.#disposed = true;
    this.#listeners.clear();
    if (this.#channel !== undefined) {
      this.#channel.onmessage = null;
      this.#channel.close();
    }
    await Promise.all(this.#providers.map((provider) => provider.destroy()));
    for (const peer of PEERS) this.#docs[peer].doc.destroy();
  }

  // --- Commands -------------------------------------------------------------------------------

  #setSignal(method: 'severSignal' | 'restoreSignal', peer: DevicePeerId, signal: Signal): void {
    this.#assertNoRitual(method);
    // Severing an undead Peer or restoring an alive one changes nothing and publishes nothing.
    if (this.#signals[peer] === signal) return;
    this.#signals[peer] = signal;
    this.#states = null;
    // Back online: swap full states with the other tabs, which missed what happened while severed.
    if (signal === 'on') this.#syncWithTabs(peer);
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

  /** In_Sync: no ritual, both signals on, and both queues empty. */
  #isInSync(states: PeerStates): boolean {
    return (
      this.#ritual === null &&
      PEERS.every((peer) => this.#signals[peer] === 'on' && states[peer].pending.length === 0)
    );
  }

  /** The id of a new ledger entry: the Mock_Engine's id, plus a document suffix when tabs share a store. */
  #entryId(peer: DevicePeerId, clock: number): string {
    const id = `ledger-${peer}-${clock}`;
    return this.#sharedStore ? `${id}-${this.#docs[peer].doc.clientID.toString(36)}` : id;
  }

  /**
   * The commit of the mutation pipeline. Every check has passed. `inSync` was read before the change;
   * `put` writes the new entity into the acting document. The acting document records the op, or, in
   * sync, hands its new state to the other document.
   */
  #commit(peer: DevicePeerId, inSync: boolean, op: PendingOp, put: (target: PeerDoc) => void): void {
    const actor = this.#docs[peer];
    const other = otherPeerOf(peer);
    const otherClock = this.#state()[other].clock;
    actor.doc.transact(() => {
      put(actor);
      actor.meta.set('clock', op.clock);
      // Exactly one Pending_Op per accepted Mutation, whatever the size of its patch.
      if (!inSync) actor.pending.push([plainOp(op)]);
    }, LOCAL_ORIGIN);
    if (inSync) {
      this.#replicate(peer, other);
      if (otherClock > op.clock) this.#docs[other].doc.transact(() => this.#docs[other].meta.set('clock', otherClock), LOCAL_ORIGIN);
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
    // Both Peers resurrecting, before any Pending_Op is delivered.
    this.#publish();
    const fail = (reason: unknown): void => {
      this.#ritual = null;
      this.#publish();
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
        fail(error);
        return;
      }
      resolveResult(summary);
    }, fail);
    return result;
  }

  /** The merge of design C11, then the document exchange. It reads the Time_Source before it changes anything. */
  #completeRitual(): MergeRitualSummary {
    // One Time_Source call per completed ritual, even when it finds no Conflict.
    const resolvedAt = this.#now();
    const states = this.#state();
    const plan = planMerge(states, this.#readAudit().length, resolvedAt);
    this.#applyMerge(states, plan);
    this.#ritual = null;
    this.#publish();
    return plan.summary;
  }

  /**
   * Writes the merge result into both documents, where it differs from what they hold, clears both
   * queues, stores the new records, and exchanges the documents' states so they converge.
   */
  #applyMerge(states: PeerStates, plan: MergePlan): void {
    for (const peer of PEERS) {
      const target = this.#docs[peer];
      const before = states[peer];
      target.doc.transact(() => {
        writeChanged(target.ledger, before.ledger, plan.ledgers[peer]);
        writeChanged(target.checkpoints, before.checkpoints, plan.checkpoints[peer]);
        if (before.clock !== plan.clock) target.meta.set('clock', plan.clock);
        if (target.pending.length > 0) target.pending.delete(0, target.pending.length);
      }, LOCAL_ORIGIN);
    }
    const first = this.#docs['device-a'];
    if (plan.summary.conflicts.length > 0) {
      first.doc.transact(() => {
        for (const record of plan.summary.conflicts) first.audit.set(record.id, { ...record });
      }, LOCAL_ORIGIN);
    }
    this.#exchange();
  }

  // --- Documents ------------------------------------------------------------------------------

  /** Hands the state `to` lacks from one document to the other. */
  #replicate(from: DevicePeerId, to: DevicePeerId): void {
    const target = this.#docs[to].doc;
    Y.applyUpdate(target, Y.encodeStateAsUpdate(this.#docs[from].doc, Y.encodeStateVector(target)), REPLICATION_ORIGIN);
  }

  /** Both directions, computed before either is applied, so the documents end with the same state. */
  #exchange(): void {
    const a = this.#docs['device-a'].doc;
    const b = this.#docs['device-b'].doc;
    const forB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
    const forA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
    Y.applyUpdate(b, forB, REPLICATION_ORIGIN);
    Y.applyUpdate(a, forA, REPLICATION_ORIGIN);
  }

  /** Loads the Seed_Data into every document that never had it. Runs once the stored updates are applied. */
  #seedUnseeded(): void {
    const unseeded = PEERS.filter((peer) => this.#docs[peer].meta.get('seeded') !== true);
    if (unseeded.length === PEERS.length) this.#loadSeed();
    else for (const peer of unseeded) this.#writeSeed(peer);
  }

  /** The construction state in both documents, then one exchange so they share the same entries. */
  #loadSeed(): void {
    for (const peer of PEERS) this.#writeSeed(peer);
    this.#exchange();
  }

  #writeSeed(peer: DevicePeerId): void {
    const target = this.#docs[peer];
    target.doc.transact(() => {
      target.ledger.clear();
      target.checkpoints.clear();
      target.audit.clear();
      if (target.pending.length > 0) target.pending.delete(0, target.pending.length);
      for (const entry of SEED_LEDGER_ENTRIES) target.ledger.set(entry.id, { ...entry });
      for (const checkpoint of SEED_PATROL_CHECKPOINTS) target.checkpoints.set(checkpoint.id, { ...checkpoint });
      target.meta.set('clock', SEED_LOGICAL_CLOCK);
      target.meta.set('seeded', true);
    }, LOCAL_ORIGIN);
  }

  /** Both Peers as their documents hold them now. */
  #state(): PeerStates {
    this.#states ??= { 'device-a': this.#readPeer('device-a'), 'device-b': this.#readPeer('device-b') };
    return this.#states;
  }

  #readPeer(peer: DevicePeerId): PeerState {
    const { ledger, checkpoints, meta, pending } = this.#docs[peer];
    const clock = meta.get('clock');
    return {
      signal: this.#signals[peer],
      clock: isFiniteNumber(clock) ? clock : SEED_LOGICAL_CLOCK,
      ledger: readEntities(ledger, isLedgerEntry, ledgerEntry),
      checkpoints: readEntities(checkpoints, isCheckpoint, patrolCheckpoint),
      pending: pending.toArray().flatMap((value) => {
        const op = readOp(value);
        return op === undefined ? [] : [op];
      }),
    };
  }

  /** The stored conflict records of both documents, one per id, in creation order. */
  #readAudit(): ConflictResolutionRecord[] {
    const byId = new Map<string, ConflictResolutionRecord>();
    for (const peer of PEERS) {
      this.#docs[peer].audit.forEach((value, key) => {
        const record = readRecord(value);
        if (record !== undefined && record.id === key && !byId.has(key)) byId.set(key, record);
      });
    }
    return [...byId.values()].sort(
      (x, y) => recordNumber(x.id) - recordNumber(y.id) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0),
    );
  }

  // --- Other tabs -----------------------------------------------------------------------------

  #onDocumentUpdate(peer: DevicePeerId, update: Uint8Array, origin: unknown): void {
    this.#states = null;
    if (origin === LOCAL_ORIGIN || origin === REPLICATION_ORIGIN) {
      // A severed Peer keeps its writes to itself; they reach the other tabs when its signal returns.
      if (this.#signals[peer] === 'on') this.#post({ kind: 'update', doc: peer, update });
    } else if (this.#hydrated) {
      // Another tab's update, or stored updates applied late: show them once, however many arrive.
      this.#queuePublish();
    }
  }

  #onTabMessage(data: unknown): void {
    if (this.#disposed || !isRecord(data) || !isPeerId(data.doc)) return;
    const peer = data.doc;
    // A severed Peer hears nothing.
    if (this.#signals[peer] === 'off') return;
    if (data.kind === 'hello') {
      this.#postState(peer);
    } else if (data.kind === 'update' && data.update instanceof Uint8Array) {
      try {
        Y.applyUpdate(this.#docs[peer].doc, data.update, REMOTE_ORIGIN);
      } catch {
        // A malformed update from another tab changes nothing.
      }
    }
  }

  /** Tells the other tabs to send their state of one document, and sends this tab's state. */
  #syncWithTabs(peer: DevicePeerId): void {
    this.#post({ kind: 'hello', doc: peer });
    this.#postState(peer);
  }

  #announce(): void {
    for (const peer of PEERS) this.#syncWithTabs(peer);
  }

  #postState(peer: DevicePeerId): void {
    this.#post({ kind: 'update', doc: peer, update: Y.encodeStateAsUpdate(this.#docs[peer].doc) });
  }

  #post(message: unknown): void {
    if (this.#channel === undefined || this.#disposed) return;
    try {
      this.#channel.postMessage(message);
    } catch {
      // A closed channel drops the message.
    }
  }

  // --- Publication ----------------------------------------------------------------------------

  #queuePublish(): void {
    if (this.#publishQueued) return;
    this.#publishQueued = true;
    queueMicrotask(() => {
      this.#publishQueued = false;
      if (!this.#disposed) this.#publish();
    });
  }

  #buildSnapshot(): EngineSnapshot {
    const stored = this.#readAudit();
    if (stored.length !== this.#auditLog.length || JSON.stringify(stored) !== JSON.stringify(this.#auditLog)) {
      this.#auditLog = Object.freeze(stored);
    }
    return buildSnapshot(this.#state(), this.#ritual !== null, this.#auditLog);
  }

  #publish(): void {
    this.#snapshot = this.#buildSnapshot();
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

// ---------------------------------------------------------------------------
// Environment lookups
// ---------------------------------------------------------------------------

/** y-indexeddb when the runtime has `indexedDB`; undefined elsewhere, so Node and Vitest run in memory. */
function persistenceFactoryOf(option: PersistenceFactory | false | undefined): PersistenceFactory | undefined {
  if (option === false) return undefined;
  if (typeof option === 'function') return option;
  let store: unknown;
  try {
    store = Reflect.get(globalThis, 'indexedDB');
  } catch {
    return undefined;
  }
  if (store === undefined || store === null) return undefined;
  return (name, doc) => new IndexeddbPersistence(name, doc);
}

/** The global BroadcastChannel when the runtime has one. */
function channelFactoryOf(option: TabChannelFactory | false | undefined): TabChannelFactory | undefined {
  if (option === false) return undefined;
  if (typeof option === 'function') return option;
  const constructor: unknown = Reflect.get(globalThis, 'BroadcastChannel');
  if (typeof constructor !== 'function') return undefined;
  return (name) => {
    const channel: unknown = Reflect.construct(constructor, [name]);
    if (!isTabChannel(channel)) throw new TypeError('YjsRevenantEngine: BroadcastChannel is not a channel.');
    // In Node an open channel keeps the process alive; the browser has no `unref`.
    const unref: unknown = Reflect.get(channel, 'unref');
    if (typeof unref === 'function') Reflect.apply(unref, channel, []);
    return channel;
  };
}

function isTabChannel(value: unknown): value is TabChannel {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'postMessage') === 'function' &&
    typeof Reflect.get(value, 'close') === 'function' &&
    'onmessage' in value
  );
}

/** Settles once every store has applied its updates, or after the timeout, or when a store fails. */
function hydrationOf(providers: readonly DocPersistence[]): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, HYDRATION_TIMEOUT_MS);
    const done = (): void => {
      clearTimeout(timer);
      resolve();
    };
    Promise.all(providers.map((provider) => provider.whenSynced)).then(done, done);
  });
}

// ---------------------------------------------------------------------------
// Reading and writing documents. Stored data crosses a trust boundary (a reload, another tab), so
// each record is checked as it is read, and a record that fails is skipped.
// ---------------------------------------------------------------------------

function peerDocOf(doc: Y.Doc): PeerDoc {
  return {
    doc,
    ledger: doc.getMap('ledger'),
    checkpoints: doc.getMap('checkpoints'),
    meta: doc.getMap('meta'),
    pending: doc.getArray('pending'),
    audit: doc.getMap('audit'),
  };
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPeerId(value: unknown): value is DevicePeerId {
  return value === 'device-a' || value === 'device-b';
}

function isLedgerEntry(value: unknown): value is LedgerEntry {
  const guards = EDITABLE_FIELD_GUARDS['ledger-entry'];
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.amount === 'number' &&
    Number.isSafeInteger(value.amount) &&
    value.amount > 0 &&
    (value.type === 'sale' || value.type === 'expense') &&
    typeof value.note === 'string' &&
    isPeerId(value.deviceId) &&
    isFiniteNumber(value.logicalClock) &&
    isFiniteNumber(value.createdAt) &&
    guards.voided(value.voided) &&
    (value.noteOverride === undefined || guards.noteOverride(value.noteOverride))
  );
}

function isCheckpoint(value: unknown): value is PatrolCheckpoint {
  const guards = EDITABLE_FIELD_GUARDS['patrol-checkpoint'];
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.postName === 'string' &&
    guards.status(value.status) &&
    guards.note(value.note) &&
    isPeerId(value.deviceId) &&
    isFiniteNumber(value.logicalClock) &&
    isFiniteNumber(value.updatedAt)
  );
}

/** The valid entities of one map, rebuilt through the entity factory (frozen, canonical key order). */
function readEntities<T extends { readonly id: string }>(
  source: Y.Map<unknown>,
  isEntity: (value: unknown) => value is T,
  build: (fields: T) => T,
): Map<string, T> {
  const entities = new Map<string, T>();
  source.forEach((value, key) => {
    if (isEntity(value) && value.id === key) entities.set(key, build(value));
  });
  return entities;
}

/** A stored Pending_Op, or undefined when it does not pass the same checks as a command's input. */
function readOp(value: unknown): PendingOp | undefined {
  if (!isRecord(value) || !isPeerId(value.peer) || !isFiniteNumber(value.clock)) return undefined;
  const { peer, clock } = value;
  try {
    switch (value.kind) {
      case 'append-ledger-entry':
        return isLedgerEntry(value.entry)
          ? { kind: 'append-ledger-entry', peer, clock, entry: ledgerEntry(value.entry) }
          : undefined;
      case 'edit-ledger-meta':
        return typeof value.entryId === 'string'
          ? { kind: 'edit-ledger-meta', peer, clock, entryId: value.entryId, patch: validateLedgerMetaPatch(value.patch) }
          : undefined;
      case 'update-checkpoint':
        return typeof value.postId === 'string' && isFiniteNumber(value.at)
          ? {
              kind: 'update-checkpoint',
              peer,
              clock,
              postId: value.postId,
              patch: validateCheckpointPatch(value.patch),
              at: value.at,
            }
          : undefined;
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/** A copy without frozen parts, safe to hand to Yjs. */
function plainOp(op: PendingOp): PendingOp {
  switch (op.kind) {
    case 'append-ledger-entry':
      return { ...op, entry: { ...op.entry } };
    case 'edit-ledger-meta':
      return { ...op, patch: { ...op.patch } };
    case 'update-checkpoint':
      return { ...op, patch: { ...op.patch } };
  }
}

function isConflictRecord(value: unknown): value is ConflictResolutionRecord {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.entityId !== 'string') return false;
  if (!isPeerId(value.winnerDevice) || typeof value.reason !== 'string') return false;
  if (!isFiniteNumber(value.clockA) || !isFiniteNumber(value.clockB) || !isFiniteNumber(value.resolvedAt)) return false;
  if (value.policy !== 'lww-logical-clock-audit' && value.policy !== 'append-only') return false;
  const ledger = EDITABLE_FIELD_GUARDS['ledger-entry'];
  const checkpoint = EDITABLE_FIELD_GUARDS['patrol-checkpoint'];
  let guard: ((candidate: unknown) => boolean) | undefined;
  if (value.entityType === 'ledger-entry') {
    guard = value.field === 'voided' ? ledger.voided : value.field === 'noteOverride' ? ledger.noteOverride : undefined;
  } else if (value.entityType === 'patrol-checkpoint') {
    guard = value.field === 'status' ? checkpoint.status : value.field === 'note' ? checkpoint.note : undefined;
  }
  return guard !== undefined && guard(value.valueA) && guard(value.valueB) && guard(value.winningValue);
}

function readRecord(value: unknown): ConflictResolutionRecord | undefined {
  return isConflictRecord(value) ? Object.freeze({ ...value }) : undefined;
}

/** The creation number of `conflict-<n>`; ids of another shape sort last. */
function recordNumber(id: string): number {
  const digits = /^conflict-(\d+)$/.exec(id)?.[1];
  return digits === undefined ? Number.MAX_SAFE_INTEGER : Number(digits);
}

/** Writes the entities of `after` that `before` lacks or holds with other content. Entities are never removed. */
function writeChanged<T extends LedgerEntry | PatrolCheckpoint>(
  target: Y.Map<unknown>,
  before: ReadonlyMap<string, T>,
  after: ReadonlyMap<string, T>,
): void {
  for (const [id, value] of after) {
    const prior = before.get(id);
    if (prior === undefined || JSON.stringify(prior) !== JSON.stringify(value)) target.set(id, { ...value });
  }
}
