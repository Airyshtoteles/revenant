// YjsRevenantEngine tests (Phase 4). The engine must behave like the Mock_Engine and leave its two
// Y.Docs identical after a Merge Ritual. Document stores and tab channels are injected, so nothing
// here needs IndexedDB, a real BroadcastChannel, or a real timer.

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';

import type {
  CheckpointStatus,
  DevicePeerId,
  EngineSnapshot,
  PeerSnapshot,
  PersistenceFactory,
  RevenantEngine,
  TabChannel,
  TabChannelFactory,
  YjsEngineConfig,
} from '../src/index';
import { MockRevenantEngine, RevenantEngineError, YjsRevenantEngine } from '../src/index';
import { createCountingTimeSource, createManualDelay } from './support/harness';

// ---------------------------------------------------------------------------
// Rigs and helpers
// ---------------------------------------------------------------------------

const PEERS: readonly DevicePeerId[] = ['device-a', 'device-b'];
const immediate = (): Promise<void> => Promise.resolve();
/** Lets every queued microtask and channel delivery run. */
const settle = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** An engine whose documents the test can read: the persistence seam hands them over. */
function createRig(config: YjsEngineConfig = {}): { engine: YjsRevenantEngine; docOf: (peer: DevicePeerId) => Y.Doc } {
  const docs = new Map<string, Y.Doc>();
  const persistence: PersistenceFactory = (name, doc) => {
    docs.set(name, doc);
    return { whenSynced: Promise.resolve(), destroy: () => undefined };
  };
  const engine = new YjsRevenantEngine({
    namespace: 'test',
    persistence,
    channel: false,
    now: createCountingTimeSource().read,
    delay: immediate,
    ...config,
  });
  const docOf = (peer: DevicePeerId): Y.Doc => {
    const doc = docs.get(`revenant:test:${peer}`);
    if (doc === undefined) throw new Error(`no document for ${peer}`);
    return doc;
  };
  return { engine, docOf };
}

/** Sales minus expenses of the entries that are not voided. */
function balance(peer: PeerSnapshot): number {
  return peer.ledgerEntries.reduce(
    (sum, entry) => (entry.voided ? sum : sum + (entry.type === 'sale' ? entry.amount : -entry.amount)),
    0,
  );
}

const signed = (entry: { readonly type: 'sale' | 'expense'; readonly amount: number }): number =>
  entry.type === 'sale' ? entry.amount : -entry.amount;

function hasEntry(snapshot: EngineSnapshot, peer: DevicePeerId, id: string): boolean {
  return snapshot.peers[peer].ledgerEntries.some((entry) => entry.id === id);
}

/** Both documents hold the same updates and the same content. */
function expectConverged(a: Y.Doc, b: Y.Doc): void {
  expect(Y.encodeStateVector(a)).toStrictEqual(Y.encodeStateVector(b));
  expect(a.toJSON()).toStrictEqual(b.toJSON());
}

function expectDeepFrozen(value: unknown, path = 'snapshot'): void {
  if (typeof value !== 'object' || value === null) return;
  expect(Object.isFrozen(value), `${path} is frozen`).toBe(true);
  for (const [key, child] of Object.entries(value)) expectDeepFrozen(child, `${path}.${key}`);
}

// ---------------------------------------------------------------------------
// Same behavior as the Mock_Engine
// ---------------------------------------------------------------------------

type Step =
  | { readonly kind: 'append'; readonly peer: DevicePeerId; readonly amount: number; readonly type: 'sale' | 'expense' }
  | { readonly kind: 'void'; readonly peer: DevicePeerId; readonly index: number; readonly voided: boolean }
  | { readonly kind: 'note'; readonly peer: DevicePeerId; readonly index: number; readonly note: string }
  | {
      readonly kind: 'post';
      readonly peer: DevicePeerId;
      readonly index: number;
      readonly status: CheckpointStatus;
      readonly note: string;
    }
  | { readonly kind: 'missing'; readonly peer: DevicePeerId }
  | { readonly kind: 'sever' | 'restore'; readonly peer: DevicePeerId }
  | { readonly kind: 'ritual' | 'reset' };

const peerArb = fc.constantFrom<DevicePeerId>(...PEERS);
const indexArb = fc.nat({ max: 20 });
const stepArb: fc.Arbitrary<Step> = fc.oneof(
  {
    weight: 5,
    // Amount 0 is invalid on purpose: both engines must reject it the same way.
    arbitrary: fc.record({
      kind: fc.constant('append' as const),
      peer: peerArb,
      amount: fc.integer({ min: 0, max: 90_000 }),
      type: fc.constantFrom('sale' as const, 'expense' as const),
    }),
  },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('void' as const), peer: peerArb, index: indexArb, voided: fc.boolean() }) },
  {
    weight: 3,
    arbitrary: fc.record({
      kind: fc.constant('note' as const),
      peer: peerArb,
      index: indexArb,
      note: fc.constantFrom('Salah input', 'Dibatalkan pembeli', ''),
    }),
  },
  {
    weight: 4,
    arbitrary: fc.record({
      kind: fc.constant('post' as const),
      peer: peerArb,
      index: indexArb,
      status: fc.constantFrom<CheckpointStatus>('unvisited', 'clear', 'alert'),
      note: fc.constantFrom('', 'Aman terkendali', 'Lampu jalan mati'),
    }),
  },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('missing' as const), peer: peerArb }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('sever' as const), peer: peerArb }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('restore' as const), peer: peerArb }) },
  { weight: 3, arbitrary: fc.record({ kind: fc.constant('ritual' as const) }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant('reset' as const) }) },
);

/** Runs one step and reports how it ended: its error code, a ritual summary, or "ok". */
async function run(engine: RevenantEngine, step: Step): Promise<string> {
  try {
    const peers = engine.getSnapshot().peers;
    switch (step.kind) {
      case 'append':
        await engine.appendLedgerEntry(step.peer, { amount: step.amount, type: step.type, note: 'n' });
        return 'ok';
      case 'void': {
        const entries = peers[step.peer].ledgerEntries;
        await engine.editLedgerMeta(step.peer, entries[step.index % entries.length]?.id ?? '', { voided: step.voided });
        return 'ok';
      }
      case 'note': {
        const entries = peers[step.peer].ledgerEntries;
        await engine.editLedgerMeta(step.peer, entries[step.index % entries.length]?.id ?? '', { noteOverride: step.note });
        return 'ok';
      }
      case 'post': {
        const posts = peers[step.peer].checkpoints;
        await engine.updateCheckpoint(step.peer, posts[step.index % posts.length]?.id ?? '', {
          status: step.status,
          note: step.note,
        });
        return 'ok';
      }
      case 'missing':
        await engine.editLedgerMeta(step.peer, 'no-such-entry', { voided: true });
        return 'ok';
      case 'sever':
        await engine.severSignal(step.peer);
        return 'ok';
      case 'restore':
        await engine.restoreSignal(step.peer);
        return 'ok';
      case 'reset':
        await engine.resetSampleData();
        return 'ok';
      case 'ritual':
        return JSON.stringify(await engine.triggerMergeRitual());
    }
  } catch (error) {
    return error instanceof RevenantEngineError ? error.code : `unexpected: ${String(error)}`;
  }
}

describe('YjsRevenantEngine', () => {
  it('gives the same snapshot and the same outcome as MockRevenantEngine after every command', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(stepArb, { maxLength: 30 }), async (steps) => {
        const mock = new MockRevenantEngine({ now: createCountingTimeSource().read, delay: immediate });
        const yjs = new YjsRevenantEngine({ now: createCountingTimeSource().read, delay: immediate });
        expect(yjs.getSnapshot()).toStrictEqual(mock.getSnapshot());
        for (const step of steps) {
          const expected = await run(mock, step);
          expect(await run(yjs, step), JSON.stringify(step)).toBe(expected);
          expect(yjs.getSnapshot(), JSON.stringify(step)).toStrictEqual(mock.getSnapshot());
        }
      }),
      { numRuns: 100 },
    );
  });

  it('keeps one ledger balance on both Peers and converges both documents after a Merge Ritual', async () => {
    const appendArb = fc.record({
      amount: fc.integer({ min: 1, max: 500_000 }),
      type: fc.constantFrom('sale' as const, 'expense' as const),
      note: fc.string({ maxLength: 8 }),
    });
    await fc.assert(
      fc.asyncProperty(
        fc.array(appendArb, { maxLength: 6 }),
        fc.array(appendArb, { maxLength: 8 }),
        fc.array(appendArb, { maxLength: 8 }),
        async (together, onlyA, onlyB) => {
          const { engine, docOf } = createRig();
          const start = balance(engine.getSnapshot().peers['device-a']);
          for (const input of together) await engine.appendLedgerEntry('device-b', input);
          await engine.severSignal('device-a');
          await engine.severSignal('device-b');
          for (const input of onlyA) await engine.appendLedgerEntry('device-a', input);
          for (const input of onlyB) await engine.appendLedgerEntry('device-b', input);
          await engine.restoreSignal('device-a');
          await engine.restoreSignal('device-b');

          const summary = await engine.triggerMergeRitual();

          const expected = start + [...together, ...onlyA, ...onlyB].reduce((sum, input) => sum + signed(input), 0);
          const { peers } = engine.getSnapshot();
          expect(balance(peers['device-a'])).toBe(expected);
          expect(balance(peers['device-b'])).toBe(expected);
          expect(summary.conflicts).toStrictEqual([]);
          expect(summary.mergedOpsCount).toStrictEqual({ 'device-a': onlyA.length, 'device-b': onlyB.length });
          expect(peers['device-a'].ledgerEntries).toStrictEqual(peers['device-b'].ledgerEntries);
          expectConverged(docOf('device-a'), docOf('device-b'));
        },
      ),
      { numRuns: 60 },
    );
  });

  it('adds one audit record per conflict and none when the same state merges again', async () => {
    const editArb = fc.record({ peer: peerArb, index: fc.nat({ max: 8 }), note: fc.constantFrom('x', 'y', 'z') });
    await fc.assert(
      fc.asyncProperty(fc.array(editArb, { minLength: 1, maxLength: 12 }), async (edits) => {
        const { engine, docOf } = createRig();
        const seeds = engine.getSnapshot().peers['device-a'].ledgerEntries;
        await engine.severSignal('device-a');
        await engine.severSignal('device-b');
        const last = new Map<string, string>();
        for (const edit of edits) {
          const id = seeds[edit.index]?.id ?? '';
          await engine.editLedgerMeta(edit.peer, id, { noteOverride: edit.note });
          last.set(`${edit.peer}|${id}`, edit.note);
        }
        await engine.restoreSignal('device-a');
        await engine.restoreSignal('device-b');

        const summary = await engine.triggerMergeRitual();

        // A conflict is an entry both Peers edited last with different notes.
        const expected = seeds.filter((seed) => {
          const a = last.get(`device-a|${seed.id}`);
          const b = last.get(`device-b|${seed.id}`);
          return a !== undefined && b !== undefined && a !== b;
        });
        expect(summary.conflicts.map((record) => record.entityId)).toStrictEqual(expected.map((seed) => seed.id));
        const log = engine.getConflictAuditLog();
        expect(log).toStrictEqual(summary.conflicts);

        // Nothing is pending now: a second ritual merges nothing and adds no record.
        const again = await engine.triggerMergeRitual();
        expect(again).toStrictEqual({ mergedOpsCount: { 'device-a': 0, 'device-b': 0 }, conflicts: [] });
        expect(engine.getConflictAuditLog()).toBe(log);

        // Delivering a document's state to the other one again changes nothing.
        const before = docOf('device-a').toJSON();
        Y.applyUpdate(docOf('device-a'), Y.encodeStateAsUpdate(docOf('device-b')));
        expect(docOf('device-a').toJSON()).toStrictEqual(before);
        expectConverged(docOf('device-a'), docOf('device-b'));
      }),
      { numRuns: 60 },
    );
  });

  // -------------------------------------------------------------------------
  // Persistence and other tabs
  // -------------------------------------------------------------------------

  it('restores entries, edits, queues, clocks, and audit records after a reload without re-seeding', async () => {
    // A store like y-indexeddb: it keeps every update and replays them when a document opens.
    const saved = new Map<string, Uint8Array[]>();
    const persistence: PersistenceFactory = (name, doc) => {
      const updates = saved.get(name) ?? [];
      saved.set(name, updates);
      const loader = {};
      const whenSynced = Promise.resolve().then(() => {
        doc.transact(() => {
          for (const update of [...updates]) Y.applyUpdate(doc, update);
        }, loader);
      });
      doc.on('update', (update: Uint8Array, origin: unknown) => {
        if (origin !== loader) updates.push(update);
      });
      return { whenSynced, destroy: () => undefined };
    };
    const open = (): YjsRevenantEngine =>
      new YjsRevenantEngine({ namespace: 'app', persistence, channel: false, now: createCountingTimeSource().read, delay: immediate });

    const first = open();
    await first.severSignal('device-a');
    await first.severSignal('device-b');
    await first.editLedgerMeta('device-a', 'seed-ledger-03', { noteOverride: 'dari A' });
    await first.editLedgerMeta('device-b', 'seed-ledger-03', { noteOverride: 'dari B' });
    await first.editLedgerMeta('device-b', 'seed-ledger-09', { voided: true });
    await first.restoreSignal('device-a');
    await first.restoreSignal('device-b');
    await first.triggerMergeRitual();
    await first.severSignal('device-a');
    const offline = await first.appendLedgerEntry('device-a', { amount: 7000, type: 'sale', note: 'tanpa sinyal' });
    const before = first.getSnapshot();

    const second = open();
    await second.restoreSignal('device-a'); // already alive: this only waits until the stored updates are applied
    const after = second.getSnapshot();

    for (const peer of PEERS) {
      expect(after.peers[peer].ledgerEntries).toStrictEqual(before.peers[peer].ledgerEntries);
      expect(after.peers[peer].checkpoints).toStrictEqual(before.peers[peer].checkpoints);
      expect(after.peers[peer].pendingOpsCount).toBe(before.peers[peer].pendingOpsCount);
      expect(after.peers[peer].logicalClock).toBe(before.peers[peer].logicalClock);
      // Signals belong to a session; a reload starts both Peers alive.
      expect(after.peers[peer].soulState).toBe('alive');
    }
    expect(after.conflictAuditLog).toStrictEqual(before.conflictAuditLog);
    expect(after.conflictAuditLog).toHaveLength(1);
    // The seed was not written over the saved edits.
    const voided = after.peers['device-b'].ledgerEntries.find((entry) => entry.id === 'seed-ledger-09');
    expect(voided?.voided).toBe(true);

    // The queued entry survives the reload and merges.
    expect(hasEntry(after, 'device-b', offline.id)).toBe(false);
    const summary = await second.triggerMergeRitual();
    expect(summary.mergedOpsCount).toStrictEqual({ 'device-a': 1, 'device-b': 0 });
    expect(hasEntry(second.getSnapshot(), 'device-b', offline.id)).toBe(true);
  });

  it('follows another tab while a Peer is alive and catches up when its signal returns', async () => {
    const open: { name: string; channel: TabChannel }[] = [];
    const channel: TabChannelFactory = (name) => {
      const self: TabChannel = {
        onmessage: null,
        postMessage: (message) => {
          const copy = structuredClone(message);
          for (const other of open) {
            if (other.name === name && other.channel !== self) queueMicrotask(() => other.channel.onmessage?.({ data: copy }));
          }
        },
        close: () => undefined,
      };
      open.push({ name, channel: self });
      return self;
    };
    const tab = (): YjsRevenantEngine =>
      new YjsRevenantEngine({ namespace: 'app', persistence: false, channel, now: createCountingTimeSource().read, delay: immediate });
    const one = tab();
    const two = tab();
    await settle();

    // Alive: an entry made in one tab shows on both handsets of the other.
    const live = await one.appendLedgerEntry('device-a', { amount: 12000, type: 'sale', note: 'langsung' });
    await settle();
    for (const peer of PEERS) expect(hasEntry(two.getSnapshot(), peer, live.id)).toBe(true);

    // Severed: device-a in tab one sends nothing and hears nothing.
    await one.severSignal('device-a');
    const quiet = await one.appendLedgerEntry('device-a', { amount: 5000, type: 'expense', note: 'sepi' });
    const heard = await two.appendLedgerEntry('device-a', { amount: 8000, type: 'sale', note: 'dari tab dua' });
    await settle();
    expect(hasEntry(two.getSnapshot(), 'device-a', quiet.id)).toBe(false);
    expect(hasEntry(one.getSnapshot(), 'device-a', heard.id)).toBe(false);
    // Both tabs made an entry at the same clock; the ids still differ.
    expect(quiet.id).not.toBe(heard.id);

    // Back online: both tabs swap states and agree, queue included.
    await one.restoreSignal('device-a');
    await settle();
    for (const peer of PEERS) {
      expect(one.getSnapshot().peers[peer].ledgerEntries).toStrictEqual(two.getSnapshot().peers[peer].ledgerEntries);
      expect(one.getSnapshot().peers[peer].pendingOpsCount).toBe(two.getSnapshot().peers[peer].pendingOpsCount);
    }
    expect(hasEntry(two.getSnapshot(), 'device-a', quiet.id)).toBe(true);
    expect(hasEntry(one.getSnapshot(), 'device-a', heard.id)).toBe(true);
    await Promise.all([one.dispose(), two.dispose()]);
  });

  // -------------------------------------------------------------------------
  // Contract
  // -------------------------------------------------------------------------

  it('freezes everything it hands out, publishes only real changes, and rejects with RevenantEngineError', async () => {
    const delay = createManualDelay('manual');
    const { engine } = createRig({ delay: delay.wait });
    // Restoring an alive Peer changes nothing, so this only waits until the documents are loaded.
    await engine.restoreSignal('device-a');
    const published: EngineSnapshot[] = [];
    engine.subscribe(() => published.push(engine.getSnapshot()));
    const first = engine.getSnapshot();
    expectDeepFrozen(first);

    // Restoring an alive Peer changes nothing: same snapshot, no notification.
    await engine.restoreSignal('device-a');
    expect(engine.getSnapshot()).toBe(first);
    expect(published).toHaveLength(0);

    const entry = await engine.appendLedgerEntry('device-a', { amount: 9000, type: 'sale', note: 'es teh' });
    expect(Object.isFrozen(entry)).toBe(true);
    expect(published).toHaveLength(1);
    expect(engine.getSnapshot()).not.toBe(first);
    expectDeepFrozen(engine.getSnapshot());

    const code = async (call: Promise<unknown>): Promise<unknown> => {
      try {
        await call;
        return 'resolved';
      } catch (error) {
        return error instanceof RevenantEngineError ? error.code : error;
      }
    };
    expect(await code(engine.severSignal('device-z' as DevicePeerId))).toBe('INVALID_PEER');
    expect(await code(engine.appendLedgerEntry('device-a', { amount: 0, type: 'sale', note: '' }))).toBe('INVALID_INPUT');
    expect(await code(engine.editLedgerMeta('device-a', 'no-such-entry', { voided: true }))).toBe('NOT_FOUND');
    await engine.severSignal('device-b');
    expect(await code(engine.triggerMergeRitual())).toBe('PEER_UNDEAD');
    await engine.restoreSignal('device-b');

    // During a ritual both Peers are resurrecting and commands that change signals are refused.
    const ritual = engine.triggerMergeRitual();
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(true);
    expect(engine.getSnapshot().peers['device-a'].soulState).toBe('resurrecting');
    expect(await code(engine.severSignal('device-a'))).toBe('MERGE_RITUAL_IN_PROGRESS');
    expect(engine.triggerMergeRitual()).toBe(ritual);
    delay.releaseNext();
    expect((await ritual).mergedOpsCount).toStrictEqual({ 'device-a': 0, 'device-b': 0 });
    expect(engine.getSnapshot().mergeRitualInProgress).toBe(false);
  });
});
