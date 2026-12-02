// Input validation for the engine's command methods (design C9). Internal: the package entry does
// not export this module. Every check throws a RevenantEngineError before the engine changes any
// state. Messages start with the method name and render caller values with formatValue, so a
// hostile value cannot flood a message.

import type {
  CheckpointPatch,
  CheckpointStatus,
  DevicePeerId,
  EditableField,
  EditableFieldValue,
  LedgerEntryType,
  LedgerMetaPatch,
  NewLedgerEntryInput,
  RevenantEngine,
  SyncedEntityType,
} from './contracts';
import { RevenantEngineError } from './errors';

/** The engine method whose name starts a message. */
type EngineMethod = keyof RevenantEngine;

/** A caller object that passed the plain-object check. Validators read only its own properties. */
type PlainRecord = Readonly<Record<string, unknown>>;

/** The type guards of one entity type's editable fields. */
type FieldGuardsOf<E extends SyncedEntityType> = {
  readonly [F in EditableField<E>]: (value: unknown) => value is EditableFieldValue<E, F>;
};

/** One type guard per editable field, so a new editable field without a guard is a type error. */
type EditableFieldGuardMap = { readonly [E in SyncedEntityType]: FieldGuardsOf<E> };

/** Message text that says what each editable field's value must be. */
type FieldTextsOf<E extends SyncedEntityType> = { readonly [F in EditableField<E>]: string };

/** A validated patch: the present editable fields of one entity type. */
type EditablePatch<E extends SyncedEntityType> = { [F in EditableField<E>]?: EditableFieldValue<E, F> };

/** Longest part of a string, in UTF-16 code units, that a message quotes. */
const MAX_QUOTED_LENGTH = 40;

const DEVICE_PEER_IDS = membersOf<DevicePeerId>({ 'device-a': true, 'device-b': true });
const LEDGER_ENTRY_TYPES = membersOf<LedgerEntryType>({ sale: true, expense: true });
const CHECKPOINT_STATUSES = membersOf<CheckpointStatus>({ unvisited: true, clear: true, alert: true });
/** The keys of NewLedgerEntryInput in canonical order: amount, type, note. */
const INPUT_FIELDS = membersOf<keyof NewLedgerEntryInput>({ amount: true, type: true, note: true });

/**
 * The editable fields of each synced entity type with their type guards. The key order of each
 * entity type's guards is the canonical field order: patch validation checks fields in this order,
 * and the merge walks fields in this order.
 */
export const EDITABLE_FIELD_GUARDS = freezeGuardMap({
  'ledger-entry': { voided: isBoolean, noteOverride: isString },
  'patrol-checkpoint': { status: isCheckpointStatus, note: isString },
});

const EXPECTED_EDITABLE_VALUES: { readonly [E in SyncedEntityType]: FieldTextsOf<E> } = {
  'ledger-entry': { voided: 'a boolean', noteOverride: 'a string' },
  'patrol-checkpoint': { status: formatChoices(CHECKPOINT_STATUSES), note: 'a string' },
};

/** The editable fields of an entity type in canonical order (the key order of EDITABLE_FIELD_GUARDS). */
export function editableFieldsOf<E extends SyncedEntityType>(entityType: E): readonly EditableField<E>[] {
  return Object.keys(EDITABLE_FIELD_GUARDS[entityType]) as EditableField<E>[];
}

/** Throws INVALID_PEER unless `peer` is "device-a" or "device-b". */
export function assertPeer(peer: unknown, method: EngineMethod): asserts peer is DevicePeerId {
  if (!isMemberOf(DEVICE_PEER_IDS, peer)) {
    throw new RevenantEngineError(
      'INVALID_PEER',
      `${method}: peer must be ${formatChoices(DEVICE_PEER_IDS)}; received ${formatValue(peer)}.`,
      'peer',
    );
  }
}

/**
 * Validates the input of appendLedgerEntry: a plain object with exactly amount, type, and note.
 * Checks the object, then unknown keys, then amount, type, and note in that order, and returns a
 * frozen copy.
 */
export function validateNewLedgerEntryInput(input: unknown): NewLedgerEntryInput {
  const method = 'appendLedgerEntry';
  const record = requirePlainObject(method, 'input', input);
  const unknownKey = findUnknownKey(record, INPUT_FIELDS);
  if (unknownKey !== undefined) {
    throw invalidInput(
      method,
      unknownKey,
      `field ${formatValue(unknownKey)} is not an input field; input fields are ${INPUT_FIELDS.join(', ')}.`,
    );
  }
  const amount = readOwn(record, 'amount');
  if (!isPositiveSafeInteger(amount)) {
    throw invalidInput(
      method,
      'amount',
      `amount must be a positive safe integer of Rupiah; received ${formatValue(amount)}.`,
    );
  }
  const type = readOwn(record, 'type');
  if (!isMemberOf(LEDGER_ENTRY_TYPES, type)) {
    throw invalidInput(
      method,
      'type',
      `type must be ${formatChoices(LEDGER_ENTRY_TYPES)}; received ${formatValue(type)}.`,
    );
  }
  const note = readOwn(record, 'note');
  if (!isString(note)) {
    throw invalidInput(method, 'note', `note must be a string; received ${formatValue(note)}.`);
  }
  return Object.freeze({ amount, type, note });
}

/** Throws INVALID_INPUT unless the id is a string. Any string passes; the engine looks it up next. */
export function validateEntityId(value: unknown, name: 'entryId' | 'postId', method: EngineMethod): string {
  if (!isString(value)) {
    throw invalidInput(method, name, `${name} must be a string; received ${formatValue(value)}.`);
  }
  return value;
}

/** Validates the patch of editLedgerMeta: `voided` (boolean), `noteOverride` (string), or both. */
export function validateLedgerMetaPatch(patch: unknown): LedgerMetaPatch {
  return validatePatch('ledger-entry', 'editLedgerMeta', patch);
}

/** Validates the patch of updateCheckpoint: `status` (CheckpointStatus), `note` (string), or both. */
export function validateCheckpointPatch(patch: unknown): CheckpointPatch {
  return validatePatch('patrol-checkpoint', 'updateCheckpoint', patch);
}

/**
 * Checks the object, then unknown keys, then the value of each present field in canonical order. A
 * field is present when its value is not undefined, and a patch needs at least one present field.
 * Returns a frozen copy that holds only the present fields, in canonical order.
 */
function validatePatch<E extends SyncedEntityType>(
  entityType: E,
  method: EngineMethod,
  patch: unknown,
): Readonly<EditablePatch<E>> {
  const record = requirePlainObject(method, 'patch', patch);
  const fields = editableFieldsOf(entityType);
  const unknownKey = findUnknownKey(record, fields);
  if (unknownKey !== undefined) {
    throw invalidInput(
      method,
      unknownKey,
      `field ${formatValue(unknownKey)} is not editable; editable fields are ${fields.join(', ')}.`,
    );
  }
  const guards: FieldGuardsOf<E> = EDITABLE_FIELD_GUARDS[entityType];
  const expected: FieldTextsOf<E> = EXPECTED_EDITABLE_VALUES[entityType];
  const result: EditablePatch<E> = {};
  let presentCount = 0;
  for (const field of fields) {
    const value = readOwn(record, field);
    if (value === undefined) continue;
    const guard = guards[field];
    if (!guard(value)) {
      throw invalidInput(method, field, `${field} must be ${expected[field]}; received ${formatValue(value)}.`);
    }
    result[field] = value;
    presentCount += 1;
  }
  if (presentCount === 0) {
    throw invalidInput(
      method,
      'patch',
      `patch must set at least one of ${fields.join(', ')}; a field set to undefined counts as unset.`,
    );
  }
  return Object.freeze(result);
}

/**
 * Renders a caller value for a message: a string with JSON.stringify, cut to 40 characters; a
 * number, boolean, undefined, or null with String; any other value by its kind, such as "an array".
 * The output stays short whatever the value.
 */
export function formatValue(value: unknown): string {
  if (typeof value === 'string') return quoteString(value);
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  if (typeof value === 'boolean' || value === undefined || value === null) return String(value);
  if (typeof value === 'bigint') return 'a bigint';
  if (typeof value === 'symbol') return 'a symbol';
  if (typeof value === 'function') return 'a function';
  if (Array.isArray(value)) return 'an array';
  return isPlainObject(value) ? 'an object' : 'a non-plain object';
}

/** JSON.stringify of a string cut to 40 code units. A cut string also states its full length. */
function quoteString(value: string): string {
  if (value.length <= MAX_QUOTED_LENGTH) return JSON.stringify(value);
  // Cut before a high surrogate at the boundary, so the cut never splits a surrogate pair.
  const boundary = value.charCodeAt(MAX_QUOTED_LENGTH - 1);
  const end = boundary >= 0xd800 && boundary <= 0xdbff ? MAX_QUOTED_LENGTH - 1 : MAX_QUOTED_LENGTH;
  return `${JSON.stringify(value.slice(0, end))} (first ${end} of ${value.length} characters)`;
}

/** Quotes each choice and joins them: `"a" or "b"`, or `"a", "b", or "c"`. */
function formatChoices(choices: readonly string[]): string {
  const quoted = choices.map((choice) => JSON.stringify(choice));
  const last = quoted.pop();
  if (last === undefined) return '';
  if (quoted.length === 0) return last;
  return `${quoted.join(', ')}${quoted.length > 1 ? ',' : ''} or ${last}`;
}

/**
 * Lists the members of a string union in message order. Call it with an explicit type argument, so a
 * missing or extra member is a type error and the runtime checks keep matching the Data_Contract.
 */
function membersOf<U extends string>(members: { readonly [K in U]: true }): readonly U[] {
  return Object.freeze(Object.keys(members) as U[]);
}

/** Freezes the map and each entity type's guards, and returns the map. */
function freezeGuardMap(map: EditableFieldGuardMap): EditableFieldGuardMap {
  for (const guards of Object.values(map)) {
    Object.freeze(guards);
  }
  return Object.freeze(map);
}

function invalidInput(method: EngineMethod, field: string, detail: string): RevenantEngineError {
  return new RevenantEngineError('INVALID_INPUT', `${method}: ${detail}`, field);
}

/** Returns the value when it is a plain object; otherwise throws INVALID_INPUT naming the parameter. */
function requirePlainObject(method: EngineMethod, parameter: 'input' | 'patch', value: unknown): PlainRecord {
  if (!isPlainObject(value)) {
    throw invalidInput(method, parameter, `${parameter} must be a plain object; received ${formatValue(value)}.`);
  }
  return value;
}

/** The first own enumerable key, in Object.keys order, that is not a known key, whatever its value. */
function findUnknownKey(record: PlainRecord, knownKeys: readonly string[]): string | undefined {
  return Object.keys(record).find((key) => !knownKeys.includes(key));
}

/** Reads an own property once. An inherited property counts as absent. */
function readOwn(record: PlainRecord, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** True for an object whose prototype is Object.prototype or null; false for arrays and class instances. */
function isPlainObject(value: unknown): value is PlainRecord {
  if (typeof value !== 'object' || value === null) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

/** True for whole numbers from 1 to Number.MAX_SAFE_INTEGER, so 0, -0, fractions, NaN, and infinities fail. */
function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isCheckpointStatus(value: unknown): value is CheckpointStatus {
  return isMemberOf(CHECKPOINT_STATUSES, value);
}

function isMemberOf<U extends string>(members: readonly U[], value: unknown): value is U {
  return members.some((member) => member === value);
}
