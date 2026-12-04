import { useEffect, useRef, useState } from 'react';
import type { DevicePeerId, EngineSnapshot } from '@revenant/core';
import { conflictsText, PEER_NAME } from '../format';
import { playCue } from '../sound';
import { startResonance, stopResonance } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';

// One polite live region for state changes, plus the low copper chime when a merge completes. Both
// follow engine snapshots: the region says each change once ("Handset A is offline", "Merge
// complete: 2 conflicts resolved"), and the chime rings when the ritual flag falls.

interface Message {
  readonly id: number;
  readonly text: string;
}

function describeChange(before: EngineSnapshot, after: EngineSnapshot, peers: readonly DevicePeerId[]): string[] {
  if (!before.mergeRitualInProgress && after.mergeRitualInProgress) {
    return ['Merge ritual started. Both handsets are syncing.'];
  }
  if (before.mergeRitualInProgress && !after.mergeRitualInProgress) {
    const resolved = after.conflictAuditLog.length - before.conflictAuditLog.length;
    return [resolved > 0 ? `Merge complete: ${conflictsText(resolved)} resolved` : 'Merge complete: no conflicts'];
  }
  const lines: string[] = [];
  for (const peer of peers) {
    const was = before.peers[peer].soulState;
    const now = after.peers[peer].soulState;
    if (was === 'alive' && now === 'undead') lines.push(`${PEER_NAME[peer]} is offline`);
    if (was === 'undead' && now === 'alive') lines.push(`${PEER_NAME[peer]} is online`);
  }
  if (after.conflictAuditLog.length < before.conflictAuditLog.length) lines.push('Sample data restored');
  return lines;
}

/** `peers` names the handsets on screen, so the single view does not announce the other one. */
export function StatusAnnouncer({ peers }: { peers: readonly DevicePeerId[] }) {
  const snapshot = useEngineSnapshot();
  const previous = useRef<EngineSnapshot>(snapshot);
  const nextId = useRef(0);
  const [messages, setMessages] = useState<readonly Message[]>([]);

  useEffect(() => {
    const before = previous.current;
    previous.current = snapshot;
    if (before === snapshot) return;
    // The copper resonance holds for the length of the ritual and gives way to the chime when it ends.
    if (!before.mergeRitualInProgress && snapshot.mergeRitualInProgress) startResonance();
    if (before.mergeRitualInProgress && !snapshot.mergeRitualInProgress) {
      stopResonance();
      playCue('chime');
    }
    const lines = describeChange(before, snapshot, peers);
    if (lines.length === 0) return;
    const added = lines.map((text) => ({ id: nextId.current++, text }));
    setMessages((current) => [...current.slice(-3), ...added]);
  }, [snapshot, peers]);

  return (
    <div role="status" aria-live="polite" className="sr-only">
      {messages.map((message) => (
        <p key={message.id}>{message.text}</p>
      ))}
    </div>
  );
}
