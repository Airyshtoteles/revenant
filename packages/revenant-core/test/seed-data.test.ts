// Seed_Data unit tests (Requirements 21.1 to 21.5).
//
// EXPECTED_LEDGER_ENTRIES and EXPECTED_CHECKPOINTS copy the design's Seed_Data tables row by row,
// so any change to src/seed-data.ts that the design does not make fails here. The scene is the
// night of 31 October 2026 in Asia/Jakarta (UTC+7); the tables and the rows below give UTC times.
// These tests only construct engines and read their snapshots. No command runs, so no Merge Ritual
// wait is involved.

import { describe, expect, it } from 'vitest';

import type {
  CheckpointStatus,
  DevicePeerId,
  EpochMillis,
  LedgerEntry,
  LedgerEntryType,
  PatrolCheckpoint,
} from '../src/index';
import { MockRevenantEngine } from '../src/index';
import { SEED_LEDGER_ENTRIES, SEED_LOGICAL_CLOCK, SEED_PATROL_CHECKPOINTS } from '../src/seed-data';

const PEERS: readonly DevicePeerId[] = ['device-a', 'device-b'];

/** The highest logical clock in the tables (post-03). Both Peers start at this clock. */
const EXPECTED_SEED_CLOCK = 15;

// --- The design's Seed_Data tables ---------------------------------------------------------------

/** Epoch milliseconds of a UTC time of day on 31 October 2026, written 'HH:mm' as in the tables. */
function utcOnSeedNight(time: string): EpochMillis {
  const millis = Date.parse(`2026-10-31T${time}:00Z`);
  if (Number.isNaN(millis)) throw new Error(`Unreadable UTC time in an expected row: ${time}`);
  return millis;
}

/** One ledger table row, in column order. Seeded entries are unvoided and have no noteOverride key. */
function ledgerRow(
  id: string,
  type: LedgerEntryType,
  amount: number,
  note: string,
  deviceId: DevicePeerId,
  logicalClock: number,
  createdAtUtc: string,
): LedgerEntry {
  const createdAt = utcOnSeedNight(createdAtUtc);
  return { id, amount, type, note, deviceId, logicalClock, createdAt, voided: false };
}

/** One checkpoint table row, in column order. */
function postRow(
  id: string,
  postName: string,
  status: CheckpointStatus,
  note: string,
  deviceId: DevicePeerId,
  logicalClock: number,
  updatedAtUtc: string,
): PatrolCheckpoint {
  const updatedAt = utcOnSeedNight(updatedAtUtc);
  return { id, postName, status, note, deviceId, logicalClock, updatedAt };
}

/** The ledger table: id, type, amount (IDR), note, deviceId, logicalClock, createdAt (UTC). */
const EXPECTED_LEDGER_ENTRIES: readonly LedgerEntry[] = [
  ledgerRow('seed-ledger-01', 'expense', 50000, 'Sewa lapak malam ini', 'device-a', 1, '10:05'),
  ledgerRow('seed-ledger-02', 'expense', 22000, 'Gas elpiji 3 kg', 'device-a', 2, '10:20'),
  ledgerRow('seed-ledger-03', 'sale', 30000, 'Martabak manis cokelat keju', 'device-a', 3, '11:10'),
  ledgerRow('seed-ledger-04', 'sale', 15000, 'Es teh manis, 3 gelas', 'device-b', 4, '11:25'),
  ledgerRow('seed-ledger-05', 'sale', 25000, 'Martabak telur spesial', 'device-b', 5, '11:40'),
  ledgerRow('seed-ledger-06', 'expense', 12000, 'Es batu, 2 kantong', 'device-b', 6, '12:00'),
  ledgerRow('seed-ledger-07', 'sale', 56000, 'Martabak manis kacang, 2 loyang', 'device-a', 7, '12:30'),
  ledgerRow('seed-ledger-08', 'sale', 8000, 'Es jeruk, 2 gelas', 'device-b', 8, '12:45'),
  ledgerRow('seed-ledger-09', 'sale', 20000, 'Pisang bakar keju', 'device-a', 9, '13:05'),
];

/** The checkpoint table: id, postName, status, note, deviceId, logicalClock, updatedAt (UTC). */
const EXPECTED_CHECKPOINTS: readonly PatrolCheckpoint[] = [
  postRow('post-01', 'Pos Kamling RT 03', 'clear', 'Lampu pos menyala, buku jaga diisi', 'device-a', 13, '14:00'),
  postRow('post-02', 'Gerbang Perumahan Utara', 'clear', 'Portal dikunci pukul 22.00', 'device-b', 14, '15:05'),
  postRow('post-03', 'Masjid Al-Ikhlas', 'alert', 'Motor tanpa pelat parkir di halaman', 'device-a', 15, '15:20'),
  postRow('post-04', 'Lapangan Voli', 'unvisited', '', 'device-b', 10, '13:30'),
  postRow('post-05', 'Gang Melati', 'unvisited', '', 'device-a', 11, '13:30'),
  postRow('post-06', 'Pos Ronda Balai Warga', 'unvisited', '', 'device-b', 12, '13:30'),
];

/** True when every value is greater than the one before it. Strings compare by UTF-16 code units. */
function isStrictlyAscending<T extends number | string>(values: readonly T[]): boolean {
  return values.every((value, index) => {
    const previous = values[index - 1];
    return previous === undefined || previous < value;
  });
}

// --- Requirement 21.1: a newly constructed engine -------------------------------------------------

describe('a newly constructed MockRevenantEngine (Requirement 21.1)', () => {
  it.each(PEERS)('loads the Seed_Data into the %s replica, alive at clock 15 with no Pending_Ops', (peer) => {
    const engine = new MockRevenantEngine();
    const replica = engine.getSnapshot().peers[peer];

    expect(replica.peer).toBe(peer);
    expect(replica.soulState).toBe('alive');
    expect(replica.pendingOpsCount).toBe(0);
    expect(engine.getPendingOpsCount(peer)).toBe(0);
    expect(replica.logicalClock).toBe(EXPECTED_SEED_CLOCK);
    expect(replica.ledgerEntries).toStrictEqual(EXPECTED_LEDGER_ENTRIES);
    expect(replica.checkpoints).toStrictEqual(EXPECTED_CHECKPOINTS);
  });

  it('starts with an empty Conflict_Audit_Log and no Merge Ritual', () => {
    const engine = new MockRevenantEngine();
    const snapshot = engine.getSnapshot();

    expect(snapshot.conflictAuditLog).toStrictEqual([]);
    expect(engine.getConflictAuditLog()).toStrictEqual([]);
    expect(snapshot.mergeRitualInProgress).toBe(false);
  });

  it('lists both replicas in canonical order', () => {
    const { peers } = new MockRevenantEngine().getSnapshot();
    for (const peer of PEERS) {
      // Every seeded createdAt differs, so the first canonical key decides the whole ledger order
      // (createdAt, then logicalClock, deviceId, and id).
      const createdAts = peers[peer].ledgerEntries.map((entry) => entry.createdAt);
      expect(isStrictlyAscending(createdAts), `${peer} ledger order`).toBe(true);
      // Checkpoints ascend by id, the patrol route order.
      const postIds = peers[peer].checkpoints.map((checkpoint) => checkpoint.id);
      expect(isStrictlyAscending(postIds), `${peer} checkpoint order`).toBe(true);
    }
  });
});

// --- Requirements 21.2 to 21.4: the seeded records ------------------------------------------------

describe('the Seed_Data records', () => {
  it('hold 9 night-market ledger entries with both sales and expenses (Requirement 21.2)', () => {
    // Requirement 21.2 asks for at least 8 entries; the design seeds 9.
    expect(SEED_LEDGER_ENTRIES).toHaveLength(9);
    expect(new Set(SEED_LEDGER_ENTRIES.map((entry) => entry.type))).toStrictEqual(
      new Set<LedgerEntryType>(['sale', 'expense']),
    );
  });

  it('give positive whole-Rupiah amounts and notes, with both Peers as authors (Requirement 21.3)', () => {
    for (const entry of SEED_LEDGER_ENTRIES) {
      expect(Number.isSafeInteger(entry.amount), `${entry.id} amount is a whole number`).toBe(true);
      expect(entry.amount, `${entry.id} amount`).toBeGreaterThan(0);
      expect(entry.note.trim(), `${entry.id} note`).not.toBe('');
      // The shape of an entry no Peer has edited: unvoided, with no noteOverride key at all.
      expect(entry.voided, `${entry.id} voided`).toBe(false);
      expect(Object.hasOwn(entry, 'noteOverride'), `${entry.id} has a noteOverride key`).toBe(false);
    }
    expect(new Set(SEED_LEDGER_ENTRIES.map((entry) => entry.deviceId))).toStrictEqual(new Set(PEERS));
  });

  it('hold 6 patrol posts with unique names and every checkpoint status (Requirement 21.4)', () => {
    // Requirement 21.4 asks for at least 5 posts; the design seeds 6.
    expect(SEED_PATROL_CHECKPOINTS).toHaveLength(6);
    const postNames = SEED_PATROL_CHECKPOINTS.map((checkpoint) => checkpoint.postName);
    expect(new Set(postNames).size).toBe(postNames.length);
    expect(new Set(SEED_PATROL_CHECKPOINTS.map((checkpoint) => checkpoint.status))).toStrictEqual(
      new Set<CheckpointStatus>(['unvisited', 'clear', 'alert']),
    );
  });

  it('are frozen, both lists and every record (design C10)', () => {
    expect(Object.isFrozen(SEED_LEDGER_ENTRIES)).toBe(true);
    expect(Object.isFrozen(SEED_PATROL_CHECKPOINTS)).toBe(true);
    for (const record of [...SEED_LEDGER_ENTRIES, ...SEED_PATROL_CHECKPOINTS]) {
      expect(Object.isFrozen(record), `${record.id} is frozen`).toBe(true);
    }
  });
});

// --- Requirement 21.5: fixed ids, clocks, and timestamps ------------------------------------------

describe('the fixed Seed_Data values (Requirement 21.5)', () => {
  it('match the design tables value for value, with 15 as the highest logical clock', () => {
    expect(SEED_LEDGER_ENTRIES).toStrictEqual(EXPECTED_LEDGER_ENTRIES);
    expect(SEED_PATROL_CHECKPOINTS).toStrictEqual(EXPECTED_CHECKPOINTS);
    expect(SEED_LOGICAL_CLOCK).toBe(EXPECTED_SEED_CLOCK);
  });

  it('give engines with different Time_Sources deep-equal initial snapshots', () => {
    const readings: EpochMillis[] = [];
    /** A Time_Source stuck at one value that records every reading. */
    function stuckAt(value: EpochMillis): () => EpochMillis {
      return () => {
        readings.push(value);
        return value;
      };
    }
    const atUnixEpoch = new MockRevenantEngine({ now: stuckAt(0) });
    const inTheFarFuture = new MockRevenantEngine({ now: stuckAt(Date.UTC(2099, 11, 31, 23, 59)) });
    const onTheSystemClock = new MockRevenantEngine();

    expect(inTheFarFuture.getSnapshot()).toStrictEqual(atUnixEpoch.getSnapshot());
    expect(onTheSystemClock.getSnapshot()).toStrictEqual(atUnixEpoch.getSnapshot());
    // Building the seed scene never reads the Time_Source, so no timestamp can come from it.
    expect(readings).toStrictEqual([]);
  });
});
