// Test harness for the Mock_Engine tests (design Testing Strategy, test support modules).
// createHarness wires a MockRevenantEngine to a counting Time_Source, a manually released Merge
// Ritual wait, and a counting listener, and runs generated commands one step at a time. Nothing
// waits on a real timer: a Merge Ritual stays resurrecting until the test releases its wait.

import type {
  DevicePeerId,
  EngineListener,
  EngineSnapshot,
  EpochMillis,
  LedgerEntry,
  MergeRitualSummary,
  MockEngineConfig,
  PatrolCheckpoint,
  RevenantEngine,
  SyncedEntityType,
  Unsubscribe,
} from '../../src/index';
import { MockRevenantEngine } from '../../src/index';
import type { CommandKind, CommandOf, EngineCommand, EntityTarget, ReleaseRitualCommand } from './arbitraries';
import { PEERS } from './arbitraries';

// ---------------------------------------------------------------------------
// Counting Time_Source
// ---------------------------------------------------------------------------

/** First value of the default Time_Source: 31 October 2026, 23:00 in Asia/Jakarta, after every seed timestamp. */
export const SCENE_TIME_START: EpochMillis = Date.UTC(2026, 9, 31, 16, 0);

/** Default difference between consecutive Time_Source values: one second. */
export const SCENE_TIME_STEP = 1_000;

export interface CountingTimeSourceOptions {
  /** The first value. A safe integer; default SCENE_TIME_START. */
  readonly start?: EpochMillis;
  /** The difference between consecutive values. A positive safe integer; default SCENE_TIME_STEP. */
  readonly step?: number;
}

/** A Time_Source that returns start, start + step, start + 2 * step, ... and records every value it returns. */
export interface CountingTimeSource {
  /** The function to pass to the engine as `now`. */
  readonly read: () => EpochMillis;
  readonly start: EpochMillis;
  readonly step: number;
  /** Number of calls so far. */
  readonly calls: number;
  /** Every value returned so far, in call order (a frozen copy). */
  readonly values: readonly EpochMillis[];
  /** The value the next call returns, without making the call. */
  peek(): EpochMillis;
}

export function createCountingTimeSource(options: CountingTimeSourceOptions = {}): CountingTimeSource {
  const { start = SCENE_TIME_START, step = SCENE_TIME_STEP } = options;
  if (!Number.isSafeInteger(start)) {
    throw new RangeError(`createCountingTimeSource: start must be a safe integer; received ${start}.`);
  }
  if (!Number.isSafeInteger(step) || step <= 0) {
    throw new RangeError(`createCountingTimeSource: step must be a positive safe integer; received ${step}.`);
  }
  const values: EpochMillis[] = [];
  const valueAt = (index: number): EpochMillis => {
    const value = start + index * step;
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`CountingTimeSource: value ${index} leaves the safe integer range.`);
    }
    return value;
  };
  return {
    read: () => {
      const value = valueAt(values.length);
      values.push(value);
      return value;
    },
    start,
    step,
    get calls() {
      return values.length;
    },
    get values() {
      return Object.freeze([...values]);
    },
    peek: () => valueAt(values.length),
  };
}

// ---------------------------------------------------------------------------
// Manual ritual wait
// ---------------------------------------------------------------------------

/** 'manual': each wait settles only through releaseNext() or rejectNext(). 'immediate': each wait resolves at once. */
export type DelayMode = 'manual' | 'immediate';

/** The Merge Ritual wait the harness passes to the engine as `delay`. */
export interface ManualDelay {
  readonly mode: DelayMode;
  /** The function to pass to the engine as `delay`. */
  readonly wait: (ms: number) => Promise<void>;
  /** The duration of every wait requested so far, in call order (a frozen copy). */
  readonly requested: readonly number[];
  /** Waits requested and not yet released or rejected; always 0 in immediate mode. */
  pendingWaits(): number;
  /** Resolves the oldest pending wait, so its ritual merges. Throws when no wait is pending. */
  releaseNext(): void;
  /** Rejects the oldest pending wait (default reason: a RitualWaitFailure), so its ritual ends without merging. */
  rejectNext(reason?: unknown): void;
}

/** The error a failRitual step, or rejectNext() without a reason, rejects a ritual wait with. */
export class RitualWaitFailure extends Error {
  constructor() {
    super('The Merge Ritual wait failed (test harness failRitual).');
    this.name = 'RitualWaitFailure';
  }
}

export function createManualDelay(mode: DelayMode = 'manual'): ManualDelay {
  const requested: number[] = [];
  const pending: { readonly resolve: () => void; readonly reject: (reason: unknown) => void }[] = [];
  const takeOldest = (method: 'releaseNext' | 'rejectNext') => {
    const oldest = pending.shift();
    if (oldest === undefined) throw new Error(`ManualDelay.${method}: no Merge Ritual wait is pending.`);
    return oldest;
  };
  return {
    mode,
    wait: (ms) => {
      requested.push(ms);
      if (mode === 'immediate') return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        pending.push({ resolve, reject });
      });
    },
    get requested() {
      return Object.freeze([...requested]);
    },
    pendingWaits: () => pending.length,
    releaseNext: () => takeOldest('releaseNext').resolve(),
    rejectNext: (reason: unknown = new RitualWaitFailure()) => takeOldest('rejectNext').reject(reason),
  };
}

// ---------------------------------------------------------------------------
// Counting listener
// ---------------------------------------------------------------------------

export interface CountingListener {
  /** The function registered with engine.subscribe; each listener has its own. */
  readonly listener: EngineListener;
  /** Calls so far. */
  readonly count: number;
  /** getSnapshot() at each call, in call order (a frozen copy). */
  readonly seen: readonly EngineSnapshot[];
  /** True from subscribe() until unsubscribe(). */
  readonly subscribed: boolean;
  /** Calls engine.subscribe(listener), also when already subscribed (the engine then changes nothing). */
  subscribe(): void;
  /** Calls the unsubscribe function from the last subscribe(), if any. */
  unsubscribe(): void;
}

export function createCountingListener(engine: Pick<RevenantEngine, 'subscribe' | 'getSnapshot'>): CountingListener {
  const seen: EngineSnapshot[] = [];
  let unsubscribeLast: Unsubscribe | null = null;
  const listener: EngineListener = () => {
    seen.push(engine.getSnapshot());
  };
  return {
    listener,
    get count() {
      return seen.length;
    },
    get seen() {
      return Object.freeze([...seen]);
    },
    get subscribed() {
      return unsubscribeLast !== null;
    },
    subscribe: () => {
      unsubscribeLast = engine.subscribe(listener);
    },
    unsubscribe: () => {
      const unsubscribe = unsubscribeLast;
      unsubscribeLast = null;
      unsubscribe?.();
    },
  };
}

// ---------------------------------------------------------------------------
// Step records
// ---------------------------------------------------------------------------

/** What each command resolves with when the engine accepts it. */
export interface CommandResults {
  readonly severSignal: void;
  readonly restoreSignal: void;
  readonly getPendingOpsCount: number;
  readonly appendLedgerEntry: LedgerEntry;
  readonly editLedgerMeta: LedgerEntry;
  readonly updateCheckpoint: PatrolCheckpoint;
  /** The ritual's summary. While a manual wait is pending, the step's outcome is 'pending' instead. */
  readonly triggerMergeRitual: MergeRitualSummary;
  /** The summary of the ritual whose wait the step released. */
  readonly releaseRitual: MergeRitualSummary;
  /** The outcome of the ritual whose wait the step rejected: always a rejection with that reason. */
  readonly failRitual: MergeRitualSummary;
  readonly resetSampleData: void;
  readonly subscribe: void;
  readonly unsubscribe: void;
}

export type SettledOutcome<T> =
  | { readonly status: 'resolved'; readonly value: T }
  | { readonly status: 'rejected'; readonly error: unknown };

/**
 * How a step's call ended. 'pending': a trigger whose manual wait is still pending; `result`
 * settles when a later step releases or fails the wait. 'skipped': a releaseRitual or failRitual
 * step with no wait pending, which called nothing.
 */
export type CallOutcome<T> =
  | SettledOutcome<T>
  | { readonly status: 'pending'; readonly result: Promise<SettledOutcome<T>> }
  | { readonly status: 'skipped' };

interface ExecutionOf<K extends CommandKind> {
  readonly kind: K;
  readonly command: CommandOf<K>;
  /** The entryId or postId an edit passed to the engine, after resolving its target; undefined otherwise. */
  readonly targetId: unknown;
  readonly outcome: CallOutcome<CommandResults[K]>;
}

type Execution = { [K in CommandKind]: ExecutionOf<K> }[CommandKind];

interface StepContext {
  /** Position among the steps this harness ran, from 0. */
  readonly index: number;
  /** getSnapshot() before the call. */
  readonly before: EngineSnapshot;
  /** getSnapshot() once the call settled (for a 'pending' trigger, right after the call). */
  readonly after: EngineSnapshot;
  /** Calls of the counting listener (slot 0) during the step. */
  readonly notifications: number;
  /** Time_Source values the engine read during the step. */
  readonly timeValues: readonly EpochMillis[];
}

/** One step: the command, how its call ended, and the engine state around it. Narrow on `kind` to type `outcome`. */
export type StepRecord = { [K in CommandKind]: ExecutionOf<K> & StepContext }[CommandKind];

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

export interface HarnessOptions {
  /** First Time_Source value. Default SCENE_TIME_START. */
  readonly timeStart?: EpochMillis;
  /** Difference between consecutive Time_Source values. Default SCENE_TIME_STEP. */
  readonly timeStep?: number;
  /** Passed to the engine as mergeRitualDurationMs; the wait records it and never sleeps. Default: unset (1500). */
  readonly mergeRitualDurationMs?: number;
  /** Default 'manual'. */
  readonly delayMode?: DelayMode;
  /** Subscribe the counting listener (slot 0) at creation. Default true. */
  readonly subscribeListener?: boolean;
}

/**
 * The engine's peer-taking methods with every argument typed unknown, so the harness can pass the
 * generated invalid values. MockRevenantEngine is assignable without a cast because TypeScript
 * compares method parameters bivariantly.
 */
interface UncheckedEngine {
  severSignal(peer: unknown): Promise<void>;
  restoreSignal(peer: unknown): Promise<void>;
  getPendingOpsCount(peer: unknown): number;
  appendLedgerEntry(peer: unknown, input: unknown): Promise<LedgerEntry>;
  editLedgerMeta(peer: unknown, entryId: unknown, patch: unknown): Promise<LedgerEntry>;
  updateCheckpoint(peer: unknown, postId: unknown, patch: unknown): Promise<PatrolCheckpoint>;
}

const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });
const RESOLVED_VOID: SettledOutcome<void> = Object.freeze({ status: 'resolved', value: undefined });
const SKIPPED: CallOutcome<never> = Object.freeze({ status: 'skipped' });

export class Harness {
  readonly engine: MockRevenantEngine;
  /** The configuration the engine was built with; `new MockRevenantEngine(harness.config)` builds a twin. */
  readonly config: MockEngineConfig;
  readonly now: CountingTimeSource;
  readonly delay: ManualDelay;
  /** The notification-counting listener, slot 0. */
  readonly listener: CountingListener;
  readonly #unchecked: UncheckedEngine;
  readonly #listeners: CountingListener[];
  readonly #steps: StepRecord[] = [];
  #running = false;

  constructor(options: HarnessOptions = {}) {
    this.now = createCountingTimeSource({ start: options.timeStart, step: options.timeStep });
    this.delay = createManualDelay(options.delayMode);
    this.config = Object.freeze({
      ...(options.mergeRitualDurationMs === undefined ? {} : { mergeRitualDurationMs: options.mergeRitualDurationMs }),
      now: this.now.read,
      delay: this.delay.wait,
    });
    this.engine = new MockRevenantEngine(this.config);
    this.#unchecked = this.engine;
    this.listener = createCountingListener(this.engine);
    this.#listeners = [this.listener];
    if (options.subscribeListener ?? true) this.listener.subscribe();
  }

  /** Every step run so far, in order (a frozen copy). */
  get steps(): readonly StepRecord[] {
    return Object.freeze([...this.#steps]);
  }

  /** The counting listener of a slot, created on first use. Slot 0 is `listener`. */
  listenerAt(slot: number): CountingListener {
    if (!Number.isSafeInteger(slot) || slot < 0) {
      throw new RangeError(`Harness.listenerAt: slot must be a whole number, 0 or more; received ${slot}.`);
    }
    let listener = this.#listeners[slot];
    while (listener === undefined) {
      this.#listeners.push(createCountingListener(this.engine));
      listener = this.#listeners[slot];
    }
    return listener;
  }

  /**
   * Runs one command and records the step. Edit targets resolve against the acting Peer's replica
   * in the `before` snapshot (see targetIds). Rejections become 'rejected' outcomes, never throws.
   * In manual mode a trigger that leaves a ritual in progress returns at once with a 'pending'
   * outcome; a later releaseRitual or failRitual step settles it. Await each step before the next.
   */
  async run(command: EngineCommand): Promise<StepRecord> {
    if (this.#running) throw new Error('Harness.run: a step is still running; await each step before the next.');
    this.#running = true;
    try {
      const before = this.engine.getSnapshot();
      const notificationsBefore = this.listener.count;
      const timeCallsBefore = this.now.calls;
      const execution = await this.#execute(command, before);
      const step: StepRecord = Object.freeze({
        ...execution,
        index: this.#steps.length,
        before,
        after: this.engine.getSnapshot(),
        notifications: this.listener.count - notificationsBefore,
        timeValues: Object.freeze(this.now.values.slice(timeCallsBefore)),
      });
      this.#steps.push(step);
      return step;
    } finally {
      this.#running = false;
    }
  }

  /** Runs the commands in order, calling onStep after each, and returns their steps. */
  async runAll(
    commands: Iterable<EngineCommand>,
    onStep?: (step: StepRecord) => void | Promise<void>,
  ): Promise<readonly StepRecord[]> {
    const steps: StepRecord[] = [];
    for (const command of commands) {
      const step = await this.run(command);
      steps.push(step);
      await onStep?.(step);
    }
    return Object.freeze(steps);
  }

  /** Runs releaseRitual steps until no wait is pending, so no Merge Ritual is left in progress. */
  async finishRituals(): Promise<readonly StepRecord[]> {
    const steps: StepRecord[] = [];
    while (this.delay.pendingWaits() > 0) steps.push(await this.run(RELEASE_RITUAL));
    return Object.freeze(steps);
  }

  async #execute(command: EngineCommand, before: EngineSnapshot): Promise<Execution> {
    const engine = this.#unchecked;
    switch (command.kind) {
      case 'severSignal':
        return { kind: command.kind, command, targetId: undefined, outcome: await outcomeOf(() => engine.severSignal(command.peer)) };
      case 'restoreSignal':
        return { kind: command.kind, command, targetId: undefined, outcome: await outcomeOf(() => engine.restoreSignal(command.peer)) };
      case 'getPendingOpsCount':
        return { kind: command.kind, command, targetId: undefined, outcome: outcomeOfSync(() => engine.getPendingOpsCount(command.peer)) };
      case 'appendLedgerEntry':
        return {
          kind: command.kind,
          command,
          targetId: undefined,
          outcome: await outcomeOf(() => engine.appendLedgerEntry(command.peer, command.input)),
        };
      case 'editLedgerMeta': {
        const targetId = resolveTarget(before, command.peer, 'ledger-entry', command.target);
        return {
          kind: command.kind,
          command,
          targetId,
          outcome: await outcomeOf(() => engine.editLedgerMeta(command.peer, targetId, command.patch)),
        };
      }
      case 'updateCheckpoint': {
        const targetId = resolveTarget(before, command.peer, 'patrol-checkpoint', command.target);
        return {
          kind: command.kind,
          command,
          targetId,
          outcome: await outcomeOf(() => engine.updateCheckpoint(command.peer, targetId, command.patch)),
        };
      }
      case 'triggerMergeRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#trigger() };
      case 'releaseRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#endRitualWait('release') };
      case 'failRitual':
        return { kind: command.kind, command, targetId: undefined, outcome: await this.#endRitualWait('fail') };
      case 'resetSampleData':
        return { kind: command.kind, command, targetId: undefined, outcome: await outcomeOf(() => this.engine.resetSampleData()) };
      case 'subscribe':
        this.listenerAt(command.slot).subscribe();
        return { kind: command.kind, command, targetId: undefined, outcome: RESOLVED_VOID };
      case 'unsubscribe':
        this.listenerAt(command.slot).unsubscribe();
        return { kind: command.kind, command, targetId: undefined, outcome: RESOLVED_VOID };
      default:
        return unknownCommand(command);
    }
  }

  async #trigger(): Promise<CallOutcome<MergeRitualSummary>> {
    const result = outcomeOf(() => this.engine.triggerMergeRitual());
    // In manual mode, a ritual in progress after the call waits for a later step: either this call
    // started it, or it joined the one already running (the engine returned that ritual's Promise).
    if (this.delay.mode === 'manual' && this.engine.getSnapshot().mergeRitualInProgress) {
      return { status: 'pending', result };
    }
    // Otherwise the Promise settles without help: a PEER_UNDEAD rejection, or an immediate wait.
    return result;
  }

  async #endRitualWait(ending: 'release' | 'fail'): Promise<CallOutcome<MergeRitualSummary>> {
    if (this.delay.pendingWaits() === 0) return SKIPPED;
    const ritual = this.#joinRitual();
    if (ending === 'release') this.delay.releaseNext();
    else this.delay.rejectNext();
    return ritual;
  }

  /**
   * The outcome of the ritual in progress, whoever started it. During a ritual,
   * triggerMergeRitual() returns that ritual's Promise without publishing, reading the
   * Time_Source, or changing state, so joining it changes nothing a test can observe.
   */
  #joinRitual(): Promise<SettledOutcome<MergeRitualSummary>> {
    if (!this.engine.getSnapshot().mergeRitualInProgress) {
      throw new Error('Harness: a Merge Ritual wait is pending, but no Merge Ritual is in progress.');
    }
    return outcomeOf(() => this.engine.triggerMergeRitual());
  }
}

export function createHarness(options?: HarnessOptions): Harness {
  return new Harness(options);
}

// ---------------------------------------------------------------------------
// Helpers for tests
// ---------------------------------------------------------------------------

/** In_Sync as the design's runtime model defines it: no ritual, both Peers alive, and both queues empty. */
export function isInSync(snapshot: EngineSnapshot): boolean {
  return (
    !snapshot.mergeRitualInProgress &&
    PEERS.every((peer) => snapshot.peers[peer].soulState === 'alive' && snapshot.peers[peer].pendingOpsCount === 0)
  );
}

/**
 * The ids an index target picks from in a Peer's replica, in pick order: ledger entries by creation
 * `logicalClock`, then `id` by UTF-16 code units, so the nine seeds come first at fixed positions;
 * checkpoints by `id`. Neither order depends on the Time_Source.
 */
export function targetIds(snapshot: EngineSnapshot, peer: DevicePeerId, entityType: SyncedEntityType): readonly string[] {
  const replica = snapshot.peers[peer];
  if (entityType === 'patrol-checkpoint') return replica.checkpoints.map((checkpoint) => checkpoint.id);
  return [...replica.ledgerEntries]
    .sort((x, y) => x.logicalClock - y.logicalClock || compareCodeUnits(x.id, y.id))
    .map((entry) => entry.id);
}

/**
 * The id an edit passes to the engine: a literal id as given, or the id at `index % length` of
 * targetIds in the acting Peer's replica. An invalid peer resolves against device-a, since the
 * engine rejects the peer before it reads the id.
 */
export function resolveTarget(
  snapshot: EngineSnapshot,
  peer: unknown,
  entityType: SyncedEntityType,
  target: EntityTarget,
): unknown {
  if (target.by === 'id') return target.id;
  if (!Number.isSafeInteger(target.index) || target.index < 0) {
    throw new RangeError(`resolveTarget: index must be a whole number, 0 or more; received ${target.index}.`);
  }
  const acting = PEERS.find((candidate) => candidate === peer) ?? 'device-a';
  const ids = targetIds(snapshot, acting, entityType);
  return ids[target.index % ids.length];
}

/**
 * Lets pending promise reactions run: `turns` microtask turns (default 20). A released wait merges
 * one turn later, so the default leaves room for callers awaiting through several async functions.
 * It uses no timers, so it also works under fake timers.
 */
export async function settle(turns = 20): Promise<void> {
  for (let turn = 0; turn < turns; turn += 1) await Promise.resolve();
}

function compareCodeUnits(x: string, y: string): number {
  return x < y ? -1 : x > y ? 1 : 0;
}

function resolved<T>(value: T): SettledOutcome<T> {
  return { status: 'resolved', value };
}

function rejected(error: unknown): SettledOutcome<never> {
  return { status: 'rejected', error };
}

/** Calls `call` and settles its Promise into an outcome. Handlers attach at once, so no rejection goes unhandled. */
function outcomeOf<T>(call: () => Promise<T>): Promise<SettledOutcome<T>> {
  let promise: Promise<T>;
  try {
    promise = call();
  } catch (error) {
    return Promise.resolve(rejected(error));
  }
  return promise.then(resolved, rejected);
}

function outcomeOfSync<T>(call: () => T): SettledOutcome<T> {
  try {
    return resolved(call());
  } catch (error) {
    return rejected(error);
  }
}

function unknownCommand(command: never): never {
  throw new Error(`Harness.run: unknown command ${JSON.stringify(command)}.`);
}
