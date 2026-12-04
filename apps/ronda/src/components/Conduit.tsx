import { useEffect, useRef, useState } from 'react';
import { attempt, mergeBlock, runMerge } from '../commands';
import { conflictsText, opsText, PEER_IDS } from '../format';
import { playCue } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { LeverGlyph, NoteGlyph } from './Glyphs';
import { Key } from './Key';
import { KeyHint } from './KeyHint';

// The central conduit of the Ritual Stage, joining Handset A and Handset B. It is an instrument: a
// mounting plate with rivets and a scale, a collar at each end, and a copper tube between them. At rest
// the tube is tarnished copper at 35% with a faint aluminum highlight on its top edge and no glow.
// While the engine reports both Peers resurrecting, full-strength light runs along the tube from each
// handset to the other and crosses at the center, behind the merge lever. When the ritual ends with new
// conflicts, a seal stamps beside the readout. Every phase follows the engine snapshot. With reduced
// motion there are no pulses and no stamp: the whole tube shows full copper while the ritual runs, and
// returns to rest at once when it ends.

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

/** Tick marks along one edge of the plate, every 10 units from x=28 to x=228; every fifth is long. */
function scale(edge: number, direction: 1 | -1): string {
  return Array.from({ length: 21 }, (_, index) => `M${28 + index * 10} ${edge}v${direction * (index % 5 === 0 ? 8 : 4)}`).join('');
}

const TOP_SCALE = scale(14, 1);
const BOTTOM_SCALE = scale(106, -1);

/** The static frame and the SVG pulses. The tube runs from x=28 to x=228 at y=44, 32 units tall. */
function ConduitFrame({ lit }: { lit: boolean }) {
  const paused = lit ? '' : '[animation-play-state:paused]';
  return (
    <svg aria-hidden="true" viewBox="0 0 256 120" className="block h-30 w-full text-ink-aluminum" fill="none" stroke="currentColor">
      <rect x={1} y={1} width={254} height={118} rx={2} strokeOpacity={0.3} />
      {[8, 248].flatMap((x) => [8, 112].map((y) => <circle key={`${x}-${y}`} cx={x} cy={y} r={2} strokeOpacity={0.3} />))}
      <path d={TOP_SCALE} strokeOpacity={0.3} />
      <path d={BOTTOM_SCALE} strokeOpacity={0.2} />
      {/* Collars where the tube meets each handset, each with two bolts. */}
      {[18, 228].map((x) => (
        <g key={x} strokeOpacity={0.5}>
          <rect x={x} y={38} width={10} height={44} rx={1} />
          <circle cx={x + 5} cy={46} r={1.5} />
          <circle cx={x + 5} cy={74} r={1.5} />
        </g>
      ))}
      {/* The tube: tarnished copper at 35%, with the aluminum highlight along its top edge. */}
      <rect x={28} y={44} width={200} height={32} className="fill-ink-resurrecting-dark/35" stroke="none" />
      <path d="M28 44.5h200" strokeOpacity={0.2} />
      {/* Reduced motion: full copper at once while lit, rest at once when not. */}
      <rect x={28} y={44} width={200} height={32} className={`fill-ink-resurrecting-dark hidden motion-reduce:block ${lit ? 'opacity-100' : 'opacity-0'}`} stroke="none" />
      {/* Motion: two pulses cross at the center. The layer cools over 300 ms when the ritual ends. */}
      <g className={`motion-reduce:hidden motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out ${lit ? 'opacity-100' : 'opacity-0'}`}>
        <rect x={28} y={44} width={36} height={32} className={`fill-ink-resurrecting-dark motion-safe:animate-conduit-ab ${paused}`} stroke="none" />
        <rect x={192} y={44} width={36} height={32} className={`fill-ink-resurrecting-dark motion-safe:animate-conduit-ba ${paused}`} stroke="none" />
      </g>
    </svg>
  );
}

/** The stamped seal beside the readout: a ring, a diamond, and the number of conflicts the merge settled. */
function SettledSeal({ count, animate }: { count: number; animate: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <svg
        aria-hidden="true"
        viewBox="0 0 64 64"
        className={`block size-16 shrink-0 -rotate-6 text-ink-aluminum ${animate ? 'motion-safe:animate-seal' : ''}`}
        fill="none"
        stroke="currentColor"
      >
        <circle cx={32} cy={32} r={29} strokeWidth={2} />
        <circle cx={32} cy={32} r={24} strokeWidth={1} strokeDasharray="2 3" />
        <path d="M32 15l11 17-11 17-11-17z" className="fill-ink-conflict-dark stroke-ink-conflict-dark" strokeWidth={2} />
      </svg>
      <p className="flex flex-col">
        <span className={ETCH}>Settled</span>
        <span className="text-base leading-6">{conflictsText(count)} resolved</span>
      </p>
    </div>
  );
}

export function Conduit() {
  const snapshot = useEngineSnapshot();
  const [notice, setNotice] = useState<string | null>(null);
  const [sealKey, setSealKey] = useState(0);
  const previous = useRef(snapshot);
  const lit = snapshot.mergeRitualInProgress;
  const blocked = mergeBlock(snapshot);
  const waiting = PEER_IDS.reduce((sum, peer) => sum + snapshot.peers[peer].pendingOpsCount, 0);
  const settled = snapshot.conflictAuditLog.length;

  // The seal stamps when a ritual ends with more records than it began with. A seal already on record
  // when this view opens appears in place.
  useEffect(() => {
    const before = previous.current;
    previous.current = snapshot;
    if (before.mergeRitualInProgress && !snapshot.mergeRitualInProgress && snapshot.conflictAuditLog.length > before.conflictAuditLog.length) {
      setSealKey((key) => key + 1);
    }
  }, [snapshot]);

  const merge = async (): Promise<void> => {
    playCue('thud');
    setNotice(await attempt(runMerge));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        {/* Halo: fades with opacity only, and only while the ritual runs. */}
        <span
          aria-hidden="true"
          className={`absolute -inset-x-3 top-1/2 h-10 -translate-y-1/2 rounded-xs bg-ink-resurrecting-dark blur-sm motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out motion-reduce:hidden ${
            lit ? 'opacity-40' : 'opacity-0'
          }`}
        />
        <ConduitFrame lit={lit} />
        <span aria-hidden="true" className="absolute top-1/2 left-1 -translate-y-1/2 font-mono text-xs">
          A
        </span>
        <span aria-hidden="true" className="absolute top-1/2 right-1 -translate-y-1/2 font-mono text-xs">
          B
        </span>
        <div className="absolute inset-0 flex items-center justify-center">
          <Key
            ground="bench"
            aria-keyshortcuts="Alt+M"
            legend={
              <>
                <LeverGlyph pulled={lit} />
                <span className="flex max-w-28 flex-col items-center gap-1 text-center leading-4">
                  Initiate Merge Ritual
                  <KeyHint keys="Alt+M" />
                </span>
              </>
            }
            disabled={blocked !== null}
            onClick={() => void merge()}
            className="relative z-10"
          />
        </div>
      </div>

      <p className="flex items-start gap-2 text-base leading-6">
        <NoteGlyph className="mt-1 size-4" />
        <span>
          {blocked ?? (waiting === 0 ? 'Both signals are up. Nothing is waiting to merge.' : `Both signals are up. ${opsText(waiting)} will merge.`)}
        </span>
      </p>
      {settled > 0 && !lit ? <SettledSeal key={sealKey} count={settled} animate={sealKey > 0} /> : null}
      {notice === null ? null : (
        <p role="alert" className="text-base leading-6">
          {notice}
        </p>
      )}
    </div>
  );
}
