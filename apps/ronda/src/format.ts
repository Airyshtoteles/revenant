import type { CheckpointStatus, ConflictResolutionRecord, DevicePeerId } from '@revenant/core';

// Display helpers only. Merge rules stay in core; this file turns snapshot values into text.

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

export const STATUS_LABEL: Readonly<Record<CheckpointStatus, string>> = {
  unvisited: 'Unvisited',
  clear: 'Clear',
  alert: 'Alert',
};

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
    case 'status':
      return {
        fieldLabel: 'Checkpoint status',
        valueA: STATUS_LABEL[record.valueA],
        valueB: STATUS_LABEL[record.valueB],
        winning: STATUS_LABEL[record.winningValue],
      };
    case 'note':
      return { fieldLabel: 'Patrol note', valueA: record.valueA, valueB: record.valueB, winning: record.winningValue };
    case 'voided':
      return {
        fieldLabel: 'Voided',
        valueA: voidedText(record.valueA),
        valueB: voidedText(record.valueB),
        winning: voidedText(record.winningValue),
      };
    case 'noteOverride':
      return { fieldLabel: 'Note override', valueA: record.valueA, valueB: record.valueB, winning: record.winningValue };
  }
}
