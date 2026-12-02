import type { ConflictResolutionRecord, DevicePeerId, LedgerEntry } from '@revenant/core';

// Display helpers only. Money and merge rules stay in core; this file turns snapshot values into text.

const RUPIAH = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const CLOCK_TIME = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Jakarta',
});

export const PEER_IDS: readonly DevicePeerId[] = ['device-a', 'device-b'];

export const PEER_NAME: Readonly<Record<DevicePeerId, string>> = {
  'device-a': 'Handset A',
  'device-b': 'Handset B',
};

/** Whole Rupiah with dot separators: 15000 gives "Rp 15.000"; a negative gives "−Rp 15.000". */
export function formatRupiah(amount: number): string {
  const sign = amount < 0 ? '\u2212' : '';
  return `${sign}Rp ${RUPIAH.format(Math.abs(amount))}`;
}

/** Digits keyed so far, shown as an amount. An empty string shows zero. */
export function formatKeyedAmount(digits: string): string {
  return `Rp ${RUPIAH.format(digits === '' ? 0 : Number(digits))}`;
}

/** A sale adds, an expense subtracts. */
export function signedAmount(entry: LedgerEntry): number {
  return entry.type === 'sale' ? entry.amount : -entry.amount;
}

/** Balance of one replica. A voided line stays in the ledger and counts for nothing. */
export function ledgerBalance(entries: readonly LedgerEntry[]): number {
  return entries.reduce((sum, entry) => (entry.voided ? sum : sum + signedAmount(entry)), 0);
}

/** The note a person reads: the override when a Peer set one, else the note written at creation. */
export function effectiveNote(entry: LedgerEntry): string {
  return entry.noteOverride ?? entry.note;
}

/** 24-hour time in Jakarta, the zone of the seed scene. */
export function formatTime(epochMillis: number): string {
  return CLOCK_TIME.format(new Date(epochMillis));
}

export function opsText(count: number): string {
  return `${count} local ${count === 1 ? 'op' : 'ops'}`;
}

export function conflictsText(count: number): string {
  return `${count} ${count === 1 ? 'conflict' : 'conflicts'}`;
}

function voidedText(value: boolean): string {
  return value ? 'Voided' : 'Valid';
}

export interface ConflictView {
  readonly fieldLabel: string;
  readonly valueA: string;
  readonly valueB: string;
  readonly winning: string;
}

/** Both values and the winning value of a record as text. The switch narrows each field's value type. */
export function viewConflict(record: ConflictResolutionRecord): ConflictView {
  switch (record.field) {
    case 'voided':
      return {
        fieldLabel: 'Voided',
        valueA: voidedText(record.valueA),
        valueB: voidedText(record.valueB),
        winning: voidedText(record.winningValue),
      };
    case 'noteOverride':
      return { fieldLabel: 'Note override', valueA: record.valueA, valueB: record.valueB, winning: record.winningValue };
    case 'status':
      return { fieldLabel: 'Checkpoint status', valueA: record.valueA, valueB: record.valueB, winning: record.winningValue };
    case 'note':
      return { fieldLabel: 'Checkpoint note', valueA: record.valueA, valueB: record.valueB, winning: record.winningValue };
  }
}
