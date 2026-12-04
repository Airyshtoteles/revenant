import { useState } from 'react';
import type { DevicePeerId, LedgerEntry } from '@revenant/core';
import { PEER_NAME } from '../format';
import { LedgerLine } from './LedgerLine';

// The ruled ledger: hairline row rules on a 48 px pitch and a vertical rule before the amount column.
// The latest line sits on top, so a new entry is always in view above the keypad.

interface LedgerProps {
  peer: DevicePeerId;
  entries: readonly LedgerEntry[];
  /** Ids of the ledger lines that a conflict record names. */
  conflictedIds: ReadonlySet<string>;
  /** Called once a Void command succeeds on one of the lines. */
  onVoided?: () => void;
}

export function Ledger({ peer, entries, conflictedIds, onVoided }: LedgerProps) {
  const [openId, setOpenId] = useState<string | null>(null);
  // Snapshots are frozen: copy before reversing.
  const latestFirst = [...entries].reverse();

  return (
    <ol aria-label={`${PEER_NAME[peer]} ledger, latest line first`} className="border-b border-ink-carbon/15">
      {latestFirst.map((entry) => (
        <LedgerLine
          key={entry.id}
          peer={peer}
          entry={entry}
          conflicted={conflictedIds.has(entry.id)}
          open={openId === entry.id}
          onToggle={() => setOpenId(openId === entry.id ? null : entry.id)}
          onVoided={onVoided}
        />
      ))}
    </ol>
  );
}
