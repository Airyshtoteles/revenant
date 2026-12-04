import { useEffect, useRef } from 'react';
import type { DevicePeerId } from '@revenant/core';
import { formatTime, PEER_NAME } from '../format';
import { useTelegraph } from '../telegraph';

// The telegraph patrol log: a recessed strip between two seams. One IBM Plex Mono line per event,
// `22:41  device-a  post-03  c18  clear  note`, on a 24 px pitch with 24-hour times in tabular
// figures. A long note wraps onto further 24 px lines. New lines slide in 8 px over 150 ms. The tape
// ends at the newest line and scrolls to it. It is silent for screen readers (the announcer speaks
// state changes) but takes focus so the keyboard can scroll it.

/** `compact` shows exactly four 24 px lines, so the log and the six-post board fit one device screen. */
export function TelegraphLog({ peer, compact = false }: { peer: DevicePeerId; compact?: boolean }) {
  const tape = useTelegraph(peer);
  const scroller = useRef<HTMLDivElement>(null);
  // Lines already on the tape when this view opens appear in place. Later ones slide in.
  const baseline = useRef<ReadonlySet<string>>(new Set(tape.map((event) => event.key)));

  useEffect(() => {
    const element = scroller.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [tape]);

  return (
    <div
      ref={scroller}
      role="log"
      aria-live="off"
      aria-label={`${PEER_NAME[peer]} telegraph patrol log`}
      tabIndex={0}
      className={`${compact ? 'h-24' : 'h-36'} shrink-0 overflow-y-auto border-y border-ink-aluminum/12 bg-surface-workbench px-3`}
    >
      {tape.map((event) => (
        <p
          key={event.key}
          className={`font-mono text-xs leading-6 tabular-nums break-words whitespace-pre-wrap ${
            baseline.current.has(event.key) ? '' : 'motion-safe:animate-feed'
          }`}
        >
          {formatTime(event.time)}
          {'  '}
          {event.deviceId}
          {'  '}
          {event.postId}
          {'  '}c{event.clock}
          {'  '}
          {event.status}
          {event.note === '' ? null : (
            <>
              {'  '}
              <span className="font-sans">{event.note}</span>
            </>
          )}
        </p>
      ))}
    </div>
  );
}
