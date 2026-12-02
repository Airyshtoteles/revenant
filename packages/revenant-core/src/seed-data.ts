// Seed_Data: the fixed demo scene that construction and resetSampleData() load into both replicas.
// The scene is 31 October 2026 in Asia/Jakarta (UTC+7). Timestamps are Date.UTC(...) calls with
// fixed UTC arguments, so they never depend on the runtime time zone; each comment gives the local
// time. Date.UTC months are 0-based, so 9 is October. Every record and both lists are frozen.

import type { LedgerEntry, PatrolCheckpoint } from './contracts';

/** Freezes every record, then the list, and returns the list. */
function freezeList<T extends object>(records: T[]): readonly T[] {
  for (const record of records) {
    Object.freeze(record);
  }
  return Object.freeze(records);
}

/**
 * Night-market cashbox entries. Keys follow the entity factory order. Every entry has
 * `voided: false` and no `noteOverride` key at all, the shape of an entry no Peer has edited.
 */
export const SEED_LEDGER_ENTRIES: readonly LedgerEntry[] = freezeList<LedgerEntry>([
  {
    id: 'seed-ledger-01',
    amount: 50000,
    type: 'expense',
    note: 'Sewa lapak malam ini',
    deviceId: 'device-a',
    logicalClock: 1,
    createdAt: Date.UTC(2026, 9, 31, 10, 5), // 17:05 local
    voided: false,
  },
  {
    id: 'seed-ledger-02',
    amount: 22000,
    type: 'expense',
    note: 'Gas elpiji 3 kg',
    deviceId: 'device-a',
    logicalClock: 2,
    createdAt: Date.UTC(2026, 9, 31, 10, 20), // 17:20 local
    voided: false,
  },
  {
    id: 'seed-ledger-03',
    amount: 30000,
    type: 'sale',
    note: 'Martabak manis cokelat keju',
    deviceId: 'device-a',
    logicalClock: 3,
    createdAt: Date.UTC(2026, 9, 31, 11, 10), // 18:10 local
    voided: false,
  },
  {
    id: 'seed-ledger-04',
    amount: 15000,
    type: 'sale',
    note: 'Es teh manis, 3 gelas',
    deviceId: 'device-b',
    logicalClock: 4,
    createdAt: Date.UTC(2026, 9, 31, 11, 25), // 18:25 local
    voided: false,
  },
  {
    id: 'seed-ledger-05',
    amount: 25000,
    type: 'sale',
    note: 'Martabak telur spesial',
    deviceId: 'device-b',
    logicalClock: 5,
    createdAt: Date.UTC(2026, 9, 31, 11, 40), // 18:40 local
    voided: false,
  },
  {
    id: 'seed-ledger-06',
    amount: 12000,
    type: 'expense',
    note: 'Es batu, 2 kantong',
    deviceId: 'device-b',
    logicalClock: 6,
    createdAt: Date.UTC(2026, 9, 31, 12, 0), // 19:00 local
    voided: false,
  },
  {
    id: 'seed-ledger-07',
    amount: 56000,
    type: 'sale',
    note: 'Martabak manis kacang, 2 loyang',
    deviceId: 'device-a',
    logicalClock: 7,
    createdAt: Date.UTC(2026, 9, 31, 12, 30), // 19:30 local
    voided: false,
  },
  {
    id: 'seed-ledger-08',
    amount: 8000,
    type: 'sale',
    note: 'Es jeruk, 2 gelas',
    deviceId: 'device-b',
    logicalClock: 8,
    createdAt: Date.UTC(2026, 9, 31, 12, 45), // 19:45 local
    voided: false,
  },
  {
    id: 'seed-ledger-09',
    amount: 20000,
    type: 'sale',
    note: 'Pisang bakar keju',
    deviceId: 'device-a',
    logicalClock: 9,
    createdAt: Date.UTC(2026, 9, 31, 13, 5), // 20:05 local
    voided: false,
  },
]);

/**
 * Night-watch posts in RT 03. The unvisited posts carry the route set-up edit at 20:30 local time;
 * the visited posts carry their latest visit.
 */
export const SEED_PATROL_CHECKPOINTS: readonly PatrolCheckpoint[] = freezeList<PatrolCheckpoint>([
  {
    id: 'post-01',
    postName: 'Pos Kamling RT 03',
    status: 'clear',
    note: 'Lampu pos menyala, buku jaga diisi',
    deviceId: 'device-a',
    logicalClock: 13,
    updatedAt: Date.UTC(2026, 9, 31, 14, 0), // 21:00 local
  },
  {
    id: 'post-02',
    postName: 'Gerbang Perumahan Utara',
    status: 'clear',
    note: 'Portal dikunci pukul 22.00',
    deviceId: 'device-b',
    logicalClock: 14,
    updatedAt: Date.UTC(2026, 9, 31, 15, 5), // 22:05 local
  },
  {
    id: 'post-03',
    postName: 'Masjid Al-Ikhlas',
    status: 'alert',
    note: 'Motor tanpa pelat parkir di halaman',
    deviceId: 'device-a',
    logicalClock: 15,
    updatedAt: Date.UTC(2026, 9, 31, 15, 20), // 22:20 local
  },
  {
    id: 'post-04',
    postName: 'Lapangan Voli',
    status: 'unvisited',
    note: '',
    deviceId: 'device-b',
    logicalClock: 10,
    updatedAt: Date.UTC(2026, 9, 31, 13, 30), // 20:30 local
  },
  {
    id: 'post-05',
    postName: 'Gang Melati',
    status: 'unvisited',
    note: '',
    deviceId: 'device-a',
    logicalClock: 11,
    updatedAt: Date.UTC(2026, 9, 31, 13, 30), // 20:30 local
  },
  {
    id: 'post-06',
    postName: 'Pos Ronda Balai Warga',
    status: 'unvisited',
    note: '',
    deviceId: 'device-b',
    logicalClock: 12,
    updatedAt: Date.UTC(2026, 9, 31, 13, 30), // 20:30 local
  },
]);

/**
 * Highest `logicalClock` in the Seed_Data (15). Both Peers start at this clock, so the first
 * accepted Mutation is stamped 16.
 */
export const SEED_LOGICAL_CLOCK = Math.max(
  ...SEED_LEDGER_ENTRIES.map((entry) => entry.logicalClock),
  ...SEED_PATROL_CHECKPOINTS.map((checkpoint) => checkpoint.logicalClock),
);
