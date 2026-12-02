import type { MergePolicyDeclaration } from './contracts';

/** Freezes the object and every object nested in it, and returns the argument with its type unchanged. */
function deepFreeze<T extends object>(value: T): T {
  const nestedValues: readonly unknown[] = Object.values(value);
  for (const nested of nestedValues) {
    if (typeof nested === 'object' && nested !== null) {
      deepFreeze(nested);
    }
  }
  Object.freeze(value);
  return value;
}

/**
 * Merge_Policy_Declaration: the MergePolicy of each synced entity type's records and of every field.
 * The satisfies check makes an entity type or field without a policy a type error (Requirement 20.5).
 */
export const MERGE_POLICY_DECLARATION = deepFreeze({
  'ledger-entry': {
    record: 'append-only',
    fields: {
      id: 'append-only',
      amount: 'append-only',
      type: 'append-only',
      note: 'append-only',
      deviceId: 'append-only',
      logicalClock: 'append-only',
      createdAt: 'append-only',
      voided: 'lww-logical-clock-audit',
      noteOverride: 'lww-logical-clock-audit',
    },
  },
  'patrol-checkpoint': {
    record: 'lww-logical-clock-audit',
    fields: {
      id: 'append-only',
      postName: 'append-only',
      status: 'lww-logical-clock-audit',
      note: 'lww-logical-clock-audit',
      deviceId: 'lww-logical-clock-audit',
      logicalClock: 'lww-logical-clock-audit',
      updatedAt: 'lww-logical-clock-audit',
    },
  },
} as const satisfies MergePolicyDeclaration);
