// Shared fast-check generators for the Mock_Engine tests (design Testing Strategy, test support
// modules). Values that both Peers may write come from small pools, so concurrent edits often touch
// the same field, sometimes with equal values. Commands are plain data: an edit names its target by
// index, and the harness resolves the index against the acting Peer's replica when the command
// runs, so one generated sequence fits every state the engine can reach. Sequences can also hold
// whole outages (sever, edit, restore, merge), because random commands rarely complete one. Every
// generated object is frozen, because fast-check replays the same values while it shrinks.

import fc from 'fast-check';

import type {
  CheckpointPatch,
  CheckpointStatus,
  DevicePeerId,
  EngineErrorCode,
  LedgerEntryType,
  LedgerMetaPatch,
  NewLedgerEntryInput,
} from '../../src/index';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Both Peers, in the engine's fixed order. */
export const PEERS: readonly DevicePeerId[] = Object.freeze(['device-a', 'device-b']);

/** Most items in a generated sequence; without outages every item is one command (design Testing Strategy). */
export const MAX_SEQUENCE_LENGTH = 40;

/** Listener slots that subscribe and unsubscribe commands address. Slot 0 is the harness's counting listener. */
export const LISTENER_SLOTS = 3;

/** `noteOverride` values of valid ledger patches. With three values, two concurrent edits agree one time in three. */
export const NOTE_OVERRIDE_POOL: readonly string[] = Object.freeze(['Salah input', 'Dibatalkan pembeli', '']);

/** `note` values of valid checkpoint patches. '' is also the seed note of the three unvisited posts. */
export const CHECKPOINT_NOTE_POOL: readonly string[] = Object.freeze(['', 'Aman terkendali', 'Lampu jalan mati']);

// ---------------------------------------------------------------------------
// Peers
// ---------------------------------------------------------------------------

export const peerArb: fc.Arbitrary<DevicePeerId> = fc.constantFrom<DevicePeerId>('device-a', 'device-b');

/** Anything but 'device-a' and 'device-b': near-miss strings, other strings, numbers, null, undefined, and objects. */
export const invalidPeerArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom('device-c', 'Device-A', 'DEVICE-B', 'device-a ', ' device-b', 'device_a', 'deviceb', 'handset-a', 'a', ''),
  fc.string({ maxLength: 12 }).filter((value) => !PEERS.some((peer) => peer === value)),
  fc.constantFrom(0, 1, -1, 0.5, Number.NaN),
  fc.constantFrom(null, undefined),
  freshFrom(
    () => ({}),
    () => ({ peer: 'device-a' }),
    () => ['device-b'],
    () => new String('device-a'),
  ),
);

// ---------------------------------------------------------------------------
// Ledger inputs: amounts, entry types, and notes
// ---------------------------------------------------------------------------

/**
 * Positive safe integers of Rupiah. Most are stall-sized multiples of 500 up to Rp 1.000.000; the
 * rest cover the whole range, with 1 and Number.MAX_SAFE_INTEGER included.
 */
export const validAmountArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 6, arbitrary: fc.integer({ min: 1, max: 2_000 }).map((units) => units * 500) },
  { weight: 2, arbitrary: fc.integer({ min: 1, max: 10_000_000 }) },
  { weight: 1, arbitrary: fc.integer({ min: 1, max: Number.MAX_SAFE_INTEGER }) },
  { weight: 1, arbitrary: fc.constantFrom(1, Number.MAX_SAFE_INTEGER) },
);

/**
 * Amounts the engine rejects: 0 and -0, negatives, fractions, NaN, both infinities, 2 ** 53 and
 * larger, numeric strings, booleans, null, undefined, a bigint, and objects.
 */
export const invalidAmountArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(0, -0, -500, -15_000, Number.MIN_SAFE_INTEGER),
  fc.integer({ min: Number.MIN_SAFE_INTEGER, max: -1 }),
  fc.constantFrom(0.5, 1_500.5, 14_999.99, -0.25),
  fc.double({ noInteger: true, noNaN: true, noDefaultInfinity: true }),
  fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
  fc.constantFrom(2 ** 53, 2 ** 53 + 2, 1e21, Number.MAX_VALUE),
  fc.constantFrom('15000', '15.000', 'Rp 15.000', ''),
  fc.constantFrom(true, false, null, undefined, 15_000n),
  freshFrom(
    () => [15_000],
    () => ({ amount: 15_000 }),
    () => new Number(15_000),
  ),
);

export const entryTypeArb: fc.Arbitrary<LedgerEntryType> = fc.constantFrom<LedgerEntryType>('sale', 'expense');

/** Entry types the engine rejects: near-miss strings and values that are not strings. */
export const invalidEntryTypeArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom('Sale', 'EXPENSE', 'refund', 'income', '', 'sale '),
  fc.constantFrom(null, undefined, 0, 1, true),
  freshFrom(
    () => ['sale'],
    () => ({ type: 'expense' }),
  ),
);

/** Any string: mostly stall notes, sometimes arbitrary ASCII or Unicode text, the empty string included. */
export const noteArb: fc.Arbitrary<string> = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom('Es teh manis, 2 gelas', 'Martabak telur', 'Parkir motor', 'Plastik kresek 1 pak', ''),
  },
  { weight: 1, arbitrary: fc.string({ maxLength: 60 }) },
  { weight: 1, arbitrary: fc.string({ unit: 'grapheme', maxLength: 12 }) },
);

/** Notes the engine rejects: values that are not strings, undefined included. */
export const invalidNoteArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(null, undefined, 0, 15_000, true),
  freshFrom(
    () => ['Es teh'],
    () => ({ text: 'Es teh' }),
    () => new String('Es teh'),
  ),
);

/** Valid appendLedgerEntry inputs; one in ten has a null prototype, which the engine accepts as a plain object. */
export const ledgerInputArb: fc.Arbitrary<NewLedgerEntryInput> = plainOrNullPrototype(
  fc
    .tuple(validAmountArb, entryTypeArb, noteArb)
    .map(([amount, type, note]): NewLedgerEntryInput => ({ amount, type, note })),
);

// ---------------------------------------------------------------------------
// Patches
// ---------------------------------------------------------------------------

const noteOverrideArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 9, arbitrary: fc.constantFrom(...NOTE_OVERRIDE_POOL) },
  { weight: 1, arbitrary: fc.string({ maxLength: 30 }) },
);

const statusArb: fc.Arbitrary<CheckpointStatus> = fc.constantFrom<CheckpointStatus>('unvisited', 'clear', 'alert');

const checkpointNoteArb: fc.Arbitrary<string> = fc.oneof(
  { weight: 9, arbitrary: fc.constantFrom(...CHECKPOINT_NOTE_POOL) },
  { weight: 1, arbitrary: fc.string({ maxLength: 30 }) },
);

/**
 * Valid editLedgerMeta patches with one or two fields, values from small pools. Some also hold the
 * other field as undefined, which counts as unset.
 */
export const ledgerMetaPatchArb: fc.Arbitrary<LedgerMetaPatch> = plainOrNullPrototype(
  fc.oneof(
    { weight: 3, arbitrary: fc.boolean().map((voided): LedgerMetaPatch => ({ voided })) },
    { weight: 3, arbitrary: noteOverrideArb.map((noteOverride): LedgerMetaPatch => ({ noteOverride })) },
    {
      weight: 2,
      arbitrary: fc
        .tuple(fc.boolean(), noteOverrideArb)
        .map(([voided, noteOverride]): LedgerMetaPatch => ({ voided, noteOverride })),
    },
    { weight: 1, arbitrary: fc.boolean().map((voided): LedgerMetaPatch => ({ voided, noteOverride: undefined })) },
    {
      weight: 1,
      arbitrary: noteOverrideArb.map((noteOverride): LedgerMetaPatch => ({ voided: undefined, noteOverride })),
    },
  ),
);

/**
 * Valid updateCheckpoint patches with one or two fields, values from small pools. Some also hold
 * the other field as undefined, which counts as unset.
 */
export const checkpointPatchArb: fc.Arbitrary<CheckpointPatch> = plainOrNullPrototype(
  fc.oneof(
    { weight: 3, arbitrary: statusArb.map((status): CheckpointPatch => ({ status })) },
    { weight: 3, arbitrary: checkpointNoteArb.map((note): CheckpointPatch => ({ note })) },
    {
      weight: 2,
      arbitrary: fc.tuple(statusArb, checkpointNoteArb).map(([status, note]): CheckpointPatch => ({ status, note })),
    },
    { weight: 1, arbitrary: statusArb.map((status): CheckpointPatch => ({ status, note: undefined })) },
    { weight: 1, arbitrary: checkpointNoteArb.map((note): CheckpointPatch => ({ status: undefined, note })) },
  ),
);

/** Ledger patches with no editable field set: no keys, or every key undefined. */
export const emptyLedgerMetaPatchArb: fc.Arbitrary<unknown> = freshFrom(
  () => ({}),
  () => ({ voided: undefined }),
  () => ({ noteOverride: undefined }),
  () => ({ voided: undefined, noteOverride: undefined }),
  () => withNullPrototype({}),
);

/** Checkpoint patches with no editable field set: no keys, or every key undefined. */
export const emptyCheckpointPatchArb: fc.Arbitrary<unknown> = freshFrom(
  () => ({}),
  () => ({ status: undefined }),
  () => ({ note: undefined }),
  () => ({ status: undefined, note: undefined }),
  () => withNullPrototype({}),
);

/**
 * Values that are not plain objects: primitives, arrays, a function, class instances, and an object
 * whose input and patch fields are all inherited.
 */
export const notPlainObjectArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(null, undefined, 0, 15_000, '', 'voided', true),
  freshFrom(
    () => [],
    () => [true, 'Salah input'],
    () => new Map([['voided', true]]),
    () => new Date(0),
    () => new Boolean(true),
    () => () => ({ voided: true }),
    () => inheriting({ amount: 15_000, type: 'sale', note: 'Es teh', voided: true, status: 'clear' }),
  ),
);

/** An invalid input or patch, and the name the engine's error must give in its `field`. */
export interface InvalidValue {
  readonly value: unknown;
  readonly field: string;
}

// Keys that are not input fields or editable fields. '__proto__' and 'constructor' become own data
// properties, because withKey defines them through a computed key.
const INPUT_UNKNOWN_KEYS = [
  'id', 'deviceId', 'logicalClock', 'createdAt', 'voided', 'noteOverride', 'Amount', 'notes', '__proto__', 'constructor', '',
];
const LEDGER_PATCH_UNKNOWN_KEYS = [
  'amount', 'type', 'note', 'id', 'deviceId', 'logicalClock', 'createdAt', 'status', 'Voided', '__proto__', 'constructor', '',
];
const CHECKPOINT_PATCH_UNKNOWN_KEYS = [
  'postName', 'id', 'deviceId', 'logicalClock', 'updatedAt', 'voided', 'noteOverride', 'Status', 'notes', '__proto__',
  'constructor', '',
];

/** Values of unknown keys. undefined is among them: an unknown key is rejected whatever its value. */
const unknownKeyValueArb: fc.Arbitrary<unknown> = fc.constantFrom(undefined, null, true, 0, 15_000, 'x');

const illTypedBooleanArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom('true', 'false', 1, 0, null, ''),
  freshFrom(
    () => [],
    () => ({}),
    () => new Boolean(true),
  ),
);

const illTypedStringArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(null, 0, 1, true, false),
  freshFrom(
    () => ['Salah input'],
    () => ({}),
    () => new String('Salah input'),
  ),
);

const illTypedStatusArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom('Clear', 'ALERT', 'visited', 'done', '', ' clear', null, true, 0),
  freshFrom(
    () => ['clear'],
    () => ({ status: 'clear' }),
  ),
);

/**
 * appendLedgerEntry inputs with exactly one fault: not a plain object (field 'input'), an unknown
 * key (the key), or an invalid or missing amount, type, or note (that field).
 */
export const invalidLedgerInputArb: fc.Arbitrary<InvalidValue> = fc.oneof(
  notPlainObjectArb.map((value) => invalidValue(value, 'input')),
  unknownKeyArb(ledgerInputArb, INPUT_UNKNOWN_KEYS),
  fc.tuple(ledgerInputArb, invalidAmountArb).map(([input, amount]) => invalidValue({ ...input, amount }, 'amount')),
  ledgerInputArb.map(({ type, note }) => invalidValue({ type, note }, 'amount')),
  fc.tuple(ledgerInputArb, invalidEntryTypeArb).map(([input, type]) => invalidValue({ ...input, type }, 'type')),
  ledgerInputArb.map(({ amount, note }) => invalidValue({ amount, note }, 'type')),
  fc.tuple(ledgerInputArb, invalidNoteArb).map(([input, note]) => invalidValue({ ...input, note }, 'note')),
  ledgerInputArb.map(({ amount, type }) => invalidValue({ amount, type }, 'note')),
);

/**
 * editLedgerMeta patches with exactly one fault: not a plain object or empty (field 'patch'), an
 * unknown key (the key), or a `voided` or `noteOverride` of the wrong type (that field).
 */
export const invalidLedgerMetaPatchArb: fc.Arbitrary<InvalidValue> = fc.oneof(
  notPlainObjectArb.map((value) => invalidValue(value, 'patch')),
  emptyLedgerMetaPatchArb.map((value) => invalidValue(value, 'patch')),
  unknownKeyArb(ledgerMetaPatchArb, LEDGER_PATCH_UNKNOWN_KEYS),
  fc
    .tuple(illTypedBooleanArb, fc.option(noteOverrideArb, { nil: undefined }))
    .map(([voided, noteOverride]) => invalidValue({ voided, noteOverride }, 'voided')),
  fc
    .tuple(fc.option(fc.boolean(), { nil: undefined }), illTypedStringArb)
    .map(([voided, noteOverride]) => invalidValue({ voided, noteOverride }, 'noteOverride')),
);

/**
 * updateCheckpoint patches with exactly one fault: not a plain object or empty (field 'patch'), an
 * unknown key (the key), a `status` outside CheckpointStatus, or a `note` that is not a string.
 */
export const invalidCheckpointPatchArb: fc.Arbitrary<InvalidValue> = fc.oneof(
  notPlainObjectArb.map((value) => invalidValue(value, 'patch')),
  emptyCheckpointPatchArb.map((value) => invalidValue(value, 'patch')),
  unknownKeyArb(checkpointPatchArb, CHECKPOINT_PATCH_UNKNOWN_KEYS),
  fc
    .tuple(illTypedStatusArb, fc.option(checkpointNoteArb, { nil: undefined }))
    .map(([status, note]) => invalidValue({ status, note }, 'status')),
  fc
    .tuple(fc.option(statusArb, { nil: undefined }), illTypedStringArb)
    .map(([status, note]) => invalidValue({ status, note }, 'note')),
);

// ---------------------------------------------------------------------------
// Ids and edit targets
// ---------------------------------------------------------------------------

/** Every id the engine can ever hold has this form: seed ledger ids, created ledger ids, and post ids. */
const ENGINE_ID_FORMAT = /^(?:seed-ledger-\d+|ledger-device-[ab]-\d+|post-\d+)$/;

/**
 * Strings no ledger replica can ever hold, at most 24 characters, so a message quotes them whole:
 * near misses of real ids (clocks start at 16, so ledger-device-a-15 never exists), a post id, and
 * other strings.
 */
export const unknownEntryIdArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom(
    'seed-ledger-00', 'seed-ledger-10', 'seed-ledger-1', 'SEED-LEDGER-01', 'seed-ledger-01 ', 'ledger-device-a-15',
    'ledger-device-b-0', 'ledger-device-a-016', 'ledger-device-c-16', 'post-01', '',
  ),
  fc.string({ maxLength: 24 }).filter((id) => !ENGINE_ID_FORMAT.test(id)),
);

/** Strings no checkpoint replica can ever hold (posts are post-01 to post-06 and are never created). */
export const unknownPostIdArb: fc.Arbitrary<string> = fc.oneof(
  fc.constantFrom('post-00', 'post-07', 'post-1', 'POST-01', 'post-01 ', 'post-001', 'seed-ledger-01', 'ledger-device-a-16', ''),
  fc.string({ maxLength: 24 }).filter((id) => !ENGINE_ID_FORMAT.test(id)),
);

/** entryId or postId values that are not strings. */
export const invalidEntityIdArb: fc.Arbitrary<unknown> = fc.oneof(
  fc.constantFrom(null, undefined, 0, 16, true),
  freshFrom(
    () => ['seed-ledger-01'],
    () => ({ id: 'post-01' }),
    () => new String('post-01'),
  ),
);

/**
 * Indexes of edit targets. Mostly 0 to 2, which pick the same seeded entity in both replicas, so
 * both Peers often edit one entity; sometimes up to 63, which reaches every entity by modulo.
 */
export const targetIndexArb: fc.Arbitrary<number> = fc.oneof(
  { weight: 3, arbitrary: fc.nat({ max: 2 }) },
  { weight: 1, arbitrary: fc.nat({ max: 63 }) },
);

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/**
 * An edit target picked when the command runs: the harness lists the acting Peer's ledger entries
 * by creation `logicalClock`, then `id` (seeds first, at fixed positions), or its checkpoints by
 * `id`, and takes the entity at `index % length`. The order ignores the Time_Source, so engines
 * with different Time_Sources pick the same entities.
 */
export interface IndexTarget {
  readonly by: 'index';
  readonly index: number;
}

/** An edit target given as a literal id, passed to the engine as is: an unknown string or a non-string. */
export interface IdTarget {
  readonly by: 'id';
  readonly id: unknown;
}

export type EntityTarget = IndexTarget | IdTarget;

// Each command type defaults to well-formed arguments. EngineCommand instantiates them with unknown,
// so it also holds the invalid calls.

export interface SeverSignalCommand<Peer = DevicePeerId> {
  readonly kind: 'severSignal';
  readonly peer: Peer;
}

export interface RestoreSignalCommand<Peer = DevicePeerId> {
  readonly kind: 'restoreSignal';
  readonly peer: Peer;
}

/** A synchronous read; an invalid peer makes it throw, which the harness records as a rejection. */
export interface GetPendingOpsCountCommand<Peer = DevicePeerId> {
  readonly kind: 'getPendingOpsCount';
  readonly peer: Peer;
}

export interface AppendLedgerEntryCommand<Peer = DevicePeerId, Input = NewLedgerEntryInput> {
  readonly kind: 'appendLedgerEntry';
  readonly peer: Peer;
  readonly input: Input;
}

export interface EditLedgerMetaCommand<
  Peer = DevicePeerId,
  Patch = LedgerMetaPatch,
  Target extends EntityTarget = IndexTarget,
> {
  readonly kind: 'editLedgerMeta';
  readonly peer: Peer;
  readonly target: Target;
  readonly patch: Patch;
}

export interface UpdateCheckpointCommand<
  Peer = DevicePeerId,
  Patch = CheckpointPatch,
  Target extends EntityTarget = IndexTarget,
> {
  readonly kind: 'updateCheckpoint';
  readonly peer: Peer;
  readonly target: Target;
  readonly patch: Patch;
}

/** Starts a Merge Ritual, joins the one in progress, or is rejected while a Peer is undead. */
export interface TriggerMergeRitualCommand {
  readonly kind: 'triggerMergeRitual';
}

/** Resolves the oldest pending ritual wait, so that ritual merges. Calls nothing when no wait is pending. */
export interface ReleaseRitualCommand {
  readonly kind: 'releaseRitual';
}

/** Rejects the oldest pending ritual wait, so that ritual ends without merging. Calls nothing when no wait is pending. */
export interface FailRitualCommand {
  readonly kind: 'failRitual';
}

export interface ResetSampleDataCommand {
  readonly kind: 'resetSampleData';
}

/** Subscribes the harness listener of a slot, 0 to LISTENER_SLOTS - 1. */
export interface SubscribeCommand {
  readonly kind: 'subscribe';
  readonly slot: number;
}

/** Calls the unsubscribe function of the slot's last subscribe, if any. */
export interface UnsubscribeCommand {
  readonly kind: 'unsubscribe';
  readonly slot: number;
}

/** A well-formed Mutation: the engine accepts it in every state, because index targets always exist. */
export type MutationCommand = AppendLedgerEntryCommand | EditLedgerMetaCommand | UpdateCheckpointCommand;

/**
 * A command whose arguments pass validation. The state can still reject it: signal commands and
 * resets during a Merge Ritual, and a trigger while a Peer is undead.
 */
export type WellFormedCommand =
  | SeverSignalCommand
  | RestoreSignalCommand
  | GetPendingOpsCountCommand
  | MutationCommand
  | TriggerMergeRitualCommand
  | ReleaseRitualCommand
  | FailRitualCommand
  | ResetSampleDataCommand
  | SubscribeCommand
  | UnsubscribeCommand;

/** Any command the harness runs, invalid arguments included. */
export type EngineCommand =
  | SeverSignalCommand<unknown>
  | RestoreSignalCommand<unknown>
  | GetPendingOpsCountCommand<unknown>
  | AppendLedgerEntryCommand<unknown, unknown>
  | EditLedgerMetaCommand<unknown, unknown, EntityTarget>
  | UpdateCheckpointCommand<unknown, unknown, EntityTarget>
  | TriggerMergeRitualCommand
  | ReleaseRitualCommand
  | FailRitualCommand
  | ResetSampleDataCommand
  | SubscribeCommand
  | UnsubscribeCommand;

export type CommandKind = EngineCommand['kind'];

/** The command type of one kind. */
export type CommandOf<K extends CommandKind> = Extract<EngineCommand, { readonly kind: K }>;

/** The rejection an invalid call must produce in every state. */
export interface ExpectedRejection {
  readonly code: EngineErrorCode;
  /** The `field` of the RevenantEngineError: the parameter or input field at fault. */
  readonly field: string;
}

/** A call that is invalid whatever the engine state, with the rejection it must produce. */
export interface InvalidCall {
  readonly command: EngineCommand;
  readonly expected: ExpectedRejection;
}

const indexTargetArb: fc.Arbitrary<IndexTarget> = targetIndexArb.map((index): IndexTarget => ({ by: 'index', index }));

export const severSignalCommandArb: fc.Arbitrary<SeverSignalCommand> = peerArb.map((peer) =>
  freezeCommand<SeverSignalCommand>({ kind: 'severSignal', peer }),
);

export const restoreSignalCommandArb: fc.Arbitrary<RestoreSignalCommand> = peerArb.map((peer) =>
  freezeCommand<RestoreSignalCommand>({ kind: 'restoreSignal', peer }),
);

export const appendLedgerEntryCommandArb: fc.Arbitrary<AppendLedgerEntryCommand> = fc
  .tuple(peerArb, ledgerInputArb)
  .map(([peer, input]) => freezeCommand<AppendLedgerEntryCommand>({ kind: 'appendLedgerEntry', peer, input }));

export const editLedgerMetaCommandArb: fc.Arbitrary<EditLedgerMetaCommand> = fc
  .tuple(peerArb, indexTargetArb, ledgerMetaPatchArb)
  .map(([peer, target, patch]) =>
    freezeCommand<EditLedgerMetaCommand>({ kind: 'editLedgerMeta', peer, target, patch }),
  );

export const updateCheckpointCommandArb: fc.Arbitrary<UpdateCheckpointCommand> = fc
  .tuple(peerArb, indexTargetArb, checkpointPatchArb)
  .map(([peer, target, patch]) =>
    freezeCommand<UpdateCheckpointCommand>({ kind: 'updateCheckpoint', peer, target, patch }),
  );

/** Well-formed Mutations of either Peer. */
export const mutationCommandArb: fc.Arbitrary<MutationCommand> = fc.oneof(
  appendLedgerEntryCommandArb,
  editLedgerMetaCommandArb,
  updateCheckpointCommandArb,
);

const getPendingOpsCountCommandArb: fc.Arbitrary<GetPendingOpsCountCommand> = peerArb.map((peer) =>
  freezeCommand<GetPendingOpsCountCommand>({ kind: 'getPendingOpsCount', peer }),
);

const TRIGGER_MERGE_RITUAL: TriggerMergeRitualCommand = Object.freeze({ kind: 'triggerMergeRitual' });
const RELEASE_RITUAL: ReleaseRitualCommand = Object.freeze({ kind: 'releaseRitual' });
const FAIL_RITUAL: FailRitualCommand = Object.freeze({ kind: 'failRitual' });
const RESET_SAMPLE_DATA: ResetSampleDataCommand = Object.freeze({ kind: 'resetSampleData' });

const slotArb: fc.Arbitrary<number> = fc.nat({ max: LISTENER_SLOTS - 1 });

/**
 * Calls that are invalid in every state, each with the rejection it must produce. Each holds one
 * fault, except the precedence cases, which hold two and expect the earlier check: the peer is
 * checked first, and a patch is validated before the id is looked up. Rejections that depend on
 * the state (MERGE_RITUAL_IN_PROGRESS, PEER_UNDEAD) are not here; a test sets up their state.
 */
export const invalidCallArb: fc.Arbitrary<InvalidCall> = fc.oneof(
  // INVALID_PEER, every other argument well-formed.
  {
    weight: 3,
    arbitrary: fc
      .tuple(invalidPeerArb, fc.oneof(severSignalCommandArb, restoreSignalCommandArb, getPendingOpsCountCommandArb, mutationCommandArb))
      .map(([peer, command]) => invalidCall({ ...command, peer }, 'INVALID_PEER', 'peer')),
  },
  // INVALID_PEER although the payload is invalid too: the peer is checked first.
  {
    weight: 1,
    arbitrary: fc.oneof(
      fc
        .tuple(invalidPeerArb, invalidLedgerInputArb)
        .map(([peer, input]) => invalidCall({ kind: 'appendLedgerEntry', peer, input: input.value }, 'INVALID_PEER', 'peer')),
      fc
        .tuple(invalidPeerArb, fc.oneof(unknownEntryIdArb, invalidEntityIdArb), invalidLedgerMetaPatchArb)
        .map(([peer, id, patch]) =>
          invalidCall({ kind: 'editLedgerMeta', peer, target: { by: 'id', id }, patch: patch.value }, 'INVALID_PEER', 'peer'),
        ),
      fc
        .tuple(invalidPeerArb, fc.oneof(unknownPostIdArb, invalidEntityIdArb), invalidCheckpointPatchArb)
        .map(([peer, id, patch]) =>
          invalidCall({ kind: 'updateCheckpoint', peer, target: { by: 'id', id }, patch: patch.value }, 'INVALID_PEER', 'peer'),
        ),
    ),
  },
  // INVALID_INPUT: one invalid field of the ledger input.
  {
    weight: 2,
    arbitrary: fc
      .tuple(peerArb, invalidLedgerInputArb)
      .map(([peer, input]) => invalidCall({ kind: 'appendLedgerEntry', peer, input: input.value }, 'INVALID_INPUT', input.field)),
  },
  // INVALID_INPUT: an invalid patch for an entity that exists.
  {
    weight: 2,
    arbitrary: fc
      .tuple(peerArb, indexTargetArb, invalidLedgerMetaPatchArb)
      .map(([peer, target, patch]) =>
        invalidCall({ kind: 'editLedgerMeta', peer, target, patch: patch.value }, 'INVALID_INPUT', patch.field),
      ),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(peerArb, indexTargetArb, invalidCheckpointPatchArb)
      .map(([peer, target, patch]) =>
        invalidCall({ kind: 'updateCheckpoint', peer, target, patch: patch.value }, 'INVALID_INPUT', patch.field),
      ),
  },
  // INVALID_INPUT: an id that is not a string, with a valid patch.
  {
    weight: 1,
    arbitrary: fc
      .tuple(peerArb, invalidEntityIdArb, ledgerMetaPatchArb)
      .map(([peer, id, patch]) =>
        invalidCall({ kind: 'editLedgerMeta', peer, target: { by: 'id', id }, patch }, 'INVALID_INPUT', 'entryId'),
      ),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(peerArb, invalidEntityIdArb, checkpointPatchArb)
      .map(([peer, id, patch]) =>
        invalidCall({ kind: 'updateCheckpoint', peer, target: { by: 'id', id }, patch }, 'INVALID_INPUT', 'postId'),
      ),
  },
  // NOT_FOUND: a string id that no replica can hold, with a valid patch.
  {
    weight: 1,
    arbitrary: fc
      .tuple(peerArb, unknownEntryIdArb, ledgerMetaPatchArb)
      .map(([peer, id, patch]) =>
        invalidCall({ kind: 'editLedgerMeta', peer, target: { by: 'id', id }, patch }, 'NOT_FOUND', 'entryId'),
      ),
  },
  {
    weight: 1,
    arbitrary: fc
      .tuple(peerArb, unknownPostIdArb, checkpointPatchArb)
      .map(([peer, id, patch]) =>
        invalidCall({ kind: 'updateCheckpoint', peer, target: { by: 'id', id }, patch }, 'NOT_FOUND', 'postId'),
      ),
  },
  // INVALID_INPUT although the id is unknown too: the patch is validated before the lookup.
  {
    weight: 1,
    arbitrary: fc.oneof(
      fc
        .tuple(peerArb, unknownEntryIdArb, invalidLedgerMetaPatchArb)
        .map(([peer, id, patch]) =>
          invalidCall(
            { kind: 'editLedgerMeta', peer, target: { by: 'id', id }, patch: patch.value },
            'INVALID_INPUT',
            patch.field,
          ),
        ),
      fc
        .tuple(peerArb, unknownPostIdArb, invalidCheckpointPatchArb)
        .map(([peer, id, patch]) =>
          invalidCall(
            { kind: 'updateCheckpoint', peer, target: { by: 'id', id }, patch: patch.value },
            'INVALID_INPUT',
            patch.field,
          ),
        ),
    ),
  },
);

// ---------------------------------------------------------------------------
// Command sequences
// ---------------------------------------------------------------------------

/** Every command kind, plus 'invalid' for the calls of invalidCallArb. */
export type WeightedKind = CommandKind | 'invalid';

/** Relative weights of the kinds in a generated command; a weight of 0 leaves the kind out. */
export type CommandWeights = { readonly [K in WeightedKind]: number };

/**
 * Default weights. Mutations dominate; restores outweigh severs, so both Peers are often alive when
 * a trigger comes; about a quarter of the steps run during a Merge Ritual; resets are rare.
 * Subscriptions are off, so only the listener tests pay for them.
 */
export const DEFAULT_COMMAND_WEIGHTS: CommandWeights = Object.freeze({
  appendLedgerEntry: 6,
  editLedgerMeta: 6,
  updateCheckpoint: 6,
  severSignal: 3,
  restoreSignal: 5,
  triggerMergeRitual: 4,
  releaseRitual: 4,
  failRitual: 1,
  resetSampleData: 1,
  getPendingOpsCount: 1,
  subscribe: 0,
  unsubscribe: 0,
  invalid: 2,
});

export interface CommandSequenceOptions {
  /**
   * Most items in a sequence. Default MAX_SEQUENCE_LENGTH (40). An item is one command, or one
   * whole outage when `outageWeight` is positive, so only then can a sequence hold more commands.
   */
  readonly maxLength?: number;
  /** Weights merged over DEFAULT_COMMAND_WEIGHTS, for example `{ resetSampleData: 0 }` or `{ subscribe: 2, unsubscribe: 2 }`. */
  readonly weights?: Partial<CommandWeights>;
  /**
   * Weight of an outage item (see outageArb) against a single-command item, which weighs
   * SINGLE_COMMAND_WEIGHT (10). Default 0: no outages. Measured over 1000 runs of 40 items: with
   * 0, about 8% of runs hold a Conflict and almost none hold two conflicting merges; with 3, about
   * half hold a Conflict and one in six hold two or more conflicting merges, at about 55 steps per run.
   * Merge-heavy properties should set it.
   */
  readonly outageWeight?: number;
}

/** The weight of a single-command item; `outageWeight` is relative to it. */
export const SINGLE_COMMAND_WEIGHT = 10;

/** Offline work during an outage: mostly edits, so both Peers often edit the same seeded field. */
const offlineMutationArb: fc.Arbitrary<MutationCommand> = fc.oneof(
  { weight: 2, arbitrary: editLedgerMetaCommandArb },
  { weight: 2, arbitrary: updateCheckpointCommandArb },
  { weight: 1, arbitrary: appendLedgerEntryCommandArb },
);

/**
 * One whole partition cycle as consecutive commands: sever one or both Peers, 1 to 6 Mutations by
 * either Peer, restore the severed Peers, trigger the Merge Ritual, 0 to 2 Mutations during the
 * ritual, and release its wait (one time in eight, fail it). The commands stay literal, so the
 * state before the outage decides their outcomes: during a ritual already in progress, for
 * example, the severs are rejected and the Mutations join that ritual.
 */
export const outageArb: fc.Arbitrary<readonly EngineCommand[]> = fc
  .tuple(
    fc.constantFrom<readonly DevicePeerId[]>(['device-a'], ['device-b'], ['device-a', 'device-b']),
    fc.array(offlineMutationArb, { minLength: 1, maxLength: 6 }),
    fc.array(mutationCommandArb, { maxLength: 2 }),
    fc.oneof({ weight: 7, arbitrary: fc.constant(RELEASE_RITUAL) }, { weight: 1, arbitrary: fc.constant(FAIL_RITUAL) }),
  )
  .map(([severed, offline, duringRitual, ending]): readonly EngineCommand[] =>
    Object.freeze([
      ...severed.map((peer) => freezeCommand<SeverSignalCommand>({ kind: 'severSignal', peer })),
      ...offline,
      ...severed.map((peer) => freezeCommand<RestoreSignalCommand>({ kind: 'restoreSignal', peer })),
      TRIGGER_MERGE_RITUAL,
      ...duringRitual,
      ending,
    ]),
  );

/** One command: well-formed commands of every kind with a positive weight, plus invalid calls. */
export function commandArb(options: CommandSequenceOptions = {}): fc.Arbitrary<EngineCommand> {
  const weights: CommandWeights = { ...DEFAULT_COMMAND_WEIGHTS, ...options.weights };
  const sources: { readonly [K in WeightedKind]: fc.Arbitrary<EngineCommand> } = {
    appendLedgerEntry: appendLedgerEntryCommandArb,
    editLedgerMeta: editLedgerMetaCommandArb,
    updateCheckpoint: updateCheckpointCommandArb,
    severSignal: severSignalCommandArb,
    restoreSignal: restoreSignalCommandArb,
    triggerMergeRitual: fc.constant(TRIGGER_MERGE_RITUAL),
    releaseRitual: fc.constant(RELEASE_RITUAL),
    failRitual: fc.constant(FAIL_RITUAL),
    resetSampleData: fc.constant(RESET_SAMPLE_DATA),
    getPendingOpsCount: getPendingOpsCountCommandArb,
    subscribe: slotArb.map((slot) => freezeCommand<SubscribeCommand>({ kind: 'subscribe', slot })),
    unsubscribe: slotArb.map((slot) => freezeCommand<UnsubscribeCommand>({ kind: 'unsubscribe', slot })),
    invalid: invalidCallArb.map((call) => call.command),
  };
  const choices: fc.WeightedArbitrary<EngineCommand>[] = [];
  for (const kind of keysOf(sources)) {
    const weight = weights[kind];
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new RangeError(`commandArb: the weight of ${kind} must be a whole number, 0 or more; received ${weight}.`);
    }
    if (weight > 0) choices.push({ weight, arbitrary: sources[kind] });
  }
  if (choices.length === 0) {
    throw new RangeError('commandArb: at least one command kind needs a positive weight.');
  }
  return fc.oneof(...choices);
}

/** One sequence item: a single command, or, when `outageWeight` is positive, sometimes a whole outage. */
function sequenceItemArb(options: CommandSequenceOptions): fc.Arbitrary<readonly EngineCommand[]> {
  const single = commandArb(options).map((command): readonly EngineCommand[] => Object.freeze([command]));
  const outageWeight = options.outageWeight ?? 0;
  if (!Number.isSafeInteger(outageWeight) || outageWeight < 0) {
    throw new RangeError(`commandSequenceArb: outageWeight must be a whole number, 0 or more; received ${outageWeight}.`);
  }
  if (outageWeight === 0) return single;
  return fc.oneof({ weight: SINGLE_COMMAND_WEIGHT, arbitrary: single }, { weight: outageWeight, arbitrary: outageArb });
}

/**
 * Plain command arrays of up to `maxLength` items (40), spread over the whole length range, with
 * each outage item flattened into its commands. Use this to reach a state before a checked call,
 * or to run one sequence on several engines; harness.runAll runs it.
 */
export function commandSequenceArb(options: CommandSequenceOptions = {}): fc.Arbitrary<EngineCommand[]> {
  const maxLength = options.maxLength ?? MAX_SEQUENCE_LENGTH;
  if ((options.outageWeight ?? 0) === 0) return fc.array(commandArb(options), { maxLength, size: 'max' });
  return fc.array(sequenceItemArb(options), { maxLength, size: 'max' }).map((items) => items.flat());
}

/** What fc.asyncModelRun calls `real`: anything that runs one command, such as a harness, or two run in lockstep. */
export interface CommandRunner<Step> {
  run(command: EngineCommand): Promise<Step>;
}

/** What fc.asyncModelRun calls `model`: the property's check of each step. */
export interface StepObserver<Step> {
  /** Receives the runner's record of each step; throw to fail the property. */
  onStep(step: Step): void | Promise<void>;
}

export type RunnableEngineCommand<Step> = fc.AsyncCommand<StepObserver<Step>, CommandRunner<Step>>;

/**
 * The same sequences as commandSequenceArb, as fc.commands items for fc.asyncModelRun (design:
 * command-sequence properties use fc.commands, which shrinks command lists well and prints a
 * replayPath). An outage is one item that runs each of its commands as its own step:
 *
 *   fc.asyncProperty(engineCommandsArb<StepRecord>(), async (commands) => {
 *     const harness = createHarness();
 *     await fc.asyncModelRun(() => ({ model: { onStep: (step) => check(step) }, real: harness }), commands);
 *   })
 */
export function engineCommandsArb<Step>(
  options: CommandSequenceOptions = {},
): fc.Arbitrary<Iterable<RunnableEngineCommand<Step>>> {
  return fc.commands<StepObserver<Step>, CommandRunner<Step>, false>(
    [sequenceItemArb(options).map((commands) => new RunnableCommand<Step>(commands))],
    { maxCommands: options.maxLength ?? MAX_SEQUENCE_LENGTH, size: 'max' },
  );
}

/** A short call-like text for a command, as fast-check prints it in counterexamples. */
export function describeCommand(command: EngineCommand): string {
  switch (command.kind) {
    case 'severSignal':
    case 'restoreSignal':
    case 'getPendingOpsCount':
      return `${command.kind}(${fc.stringify(command.peer)})`;
    case 'appendLedgerEntry':
      return `appendLedgerEntry(${fc.stringify(command.peer)}, ${fc.stringify(command.input)})`;
    case 'editLedgerMeta':
    case 'updateCheckpoint':
      return `${command.kind}(${fc.stringify(command.peer)}, ${describeTarget(command.target)}, ${fc.stringify(command.patch)})`;
    case 'subscribe':
    case 'unsubscribe':
      return `${command.kind}(slot ${command.slot})`;
    case 'triggerMergeRitual':
    case 'releaseRitual':
    case 'failRitual':
    case 'resetSampleData':
      return `${command.kind}()`;
  }
}

/**
 * One sequence item as fc.asyncModelRun runs it: `real` runs each of its commands as its own step,
 * and `model` checks every step. An item holds one command, or the commands of one outage.
 */
class RunnableCommand<Step> implements RunnableEngineCommand<Step> {
  readonly commands: readonly EngineCommand[];

  constructor(commands: readonly EngineCommand[]) {
    this.commands = commands;
  }

  /** Every command applies in every state; the engine decides its outcome. */
  check(): boolean {
    return true;
  }

  async run(model: StepObserver<Step>, real: CommandRunner<Step>): Promise<void> {
    for (const command of this.commands) await model.onStep(await real.run(command));
  }

  toString(): string {
    const text = this.commands.map(describeCommand).join('; ');
    return this.commands.length === 1 ? text : `outage[${text}]`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function describeTarget(target: EntityTarget): string {
  return target.by === 'index' ? `index ${target.index}` : `id ${fc.stringify(target.id)}`;
}

/** One of the factories' values, made fresh and frozen for every generated value, so no two runs share an object. */
function freshFrom(...makers: readonly (() => unknown)[]): fc.Arbitrary<unknown> {
  return fc.constantFrom(...makers).map((make) => deepFreeze(make()));
}

/** The generated objects, frozen; one in ten is copied onto a null prototype first. */
function plainOrNullPrototype<T extends object>(arb: fc.Arbitrary<T>): fc.Arbitrary<T> {
  return fc
    .oneof({ weight: 9, arbitrary: arb }, { weight: 1, arbitrary: arb.map(withNullPrototype) })
    .map(deepFreeze);
}

/** A copy of the object on a null prototype. The engine treats it as a plain object. */
function withNullPrototype<T extends object>(value: T): T {
  return Object.assign(Object.create(null), value);
}

/** An object whose fields are all inherited, so it is not a plain object. It prints as Object.create(...). */
function inheriting(fields: object): object {
  const value: object = Object.create(fields);
  Object.defineProperty(value, fc.toStringMethod, { value: () => `Object.create(${fc.stringify(fields)})` });
  return value;
}

/** A copy of the object with one more own data property; a computed key also works for '__proto__'. */
function withKey(base: object, key: string, value: unknown): object {
  return { ...base, [key]: value };
}

/** A valid input or patch (or none) plus one unknown key; the engine must name that key. */
function unknownKeyArb(base: fc.Arbitrary<object>, keys: readonly string[]): fc.Arbitrary<InvalidValue> {
  return fc
    .tuple(fc.option(base, { nil: undefined }), fc.constantFrom(...keys), unknownKeyValueArb)
    .map(([valid, key, value]) => invalidValue(withKey(valid ?? {}, key, value), key));
}

function invalidValue(value: unknown, field: string): InvalidValue {
  return deepFreeze({ value, field });
}

function invalidCall(command: EngineCommand, code: EngineErrorCode, field: string): InvalidCall {
  return deepFreeze({ command, expected: { code, field } });
}

function freezeCommand<C extends EngineCommand>(command: C): C {
  return deepFreeze(command);
}

/** Freezes the value and every object reachable through own enumerable properties, and returns it. */
function deepFreeze<T>(value: T): T {
  if ((typeof value === 'object' && value !== null) || typeof value === 'function') {
    if (!Object.isFrozen(value)) {
      Object.freeze(value);
      for (const child of Object.values(value)) deepFreeze(child);
    }
  }
  return value;
}

/** The keys of a record whose keys are exactly K. */
function keysOf<K extends string>(record: { readonly [P in K]: unknown }): readonly K[] {
  return Object.keys(record) as K[];
}
