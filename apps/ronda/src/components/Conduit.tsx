import { useState } from 'react';
import { attempt, mergeBlock, runMerge } from '../commands';
import { opsText, PEER_IDS } from '../format';
import { playCue } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { LeverGlyph, NoteGlyph } from './Glyphs';
import { Key } from './Key';

// The central conduit of the Ritual Stage, joining Handset A and Handset B. At rest it is tarnished
// copper at 35% with a faint aluminum highlight on its top edge and no glow. While the engine
// reports both Peers resurrecting, full-strength light runs along it from each handset to the
// other and crosses at the center, behind the merge lever. Every phase follows the engine snapshot.
// With reduced motion there are no pulses: the whole conduit shows full copper while the ritual
// runs and returns to rest at once when it ends.

export function Conduit() {
  const snapshot = useEngineSnapshot();
  const [notice, setNotice] = useState<string | null>(null);
  const lit = snapshot.mergeRitualInProgress;
  const blocked = mergeBlock(snapshot);
  const waiting = PEER_IDS.reduce((sum, peer) => sum + snapshot.peers[peer].pendingOpsCount, 0);

  const merge = async (): Promise<void> => {
    playCue('thud');
    setNotice(await attempt(runMerge));
  };

  const pausedUnlessLit = lit ? '' : '[animation-play-state:paused]';

  return (
    <div className="flex flex-col gap-3">
      <div className="relative flex min-h-12 items-center justify-center">
        {/* Halo: fades with opacity only, and only while the ritual runs. */}
        <span
          aria-hidden="true"
          className={`absolute -inset-x-3 top-1/2 h-4 -translate-y-1/2 rounded-xs bg-ink-resurrecting-dark blur-sm motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out motion-reduce:hidden ${
            lit ? 'opacity-40' : 'opacity-0'
          }`}
        />
        <span
          aria-hidden="true"
          className="absolute -inset-x-3 top-1/2 h-4 -translate-y-1/2 overflow-hidden rounded-xs border-t border-ink-aluminum/20 bg-ink-resurrecting-dark/35"
        >
          {/* Reduced motion: full copper at once while lit, rest at once when not. */}
          <span className={`absolute inset-0 hidden bg-ink-resurrecting-dark motion-reduce:block ${lit ? 'opacity-100' : 'opacity-0'}`} />
          {/* Motion: two pulses cross at the center. The layer cools over 300 ms when the ritual ends. */}
          <span
            className={`absolute inset-0 motion-reduce:hidden motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out ${
              lit ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span className={`absolute inset-0 motion-safe:animate-pulse-ab ${pausedUnlessLit}`}>
              <span className="absolute inset-y-0 left-1/2 w-16 -translate-x-1/2 bg-ink-resurrecting-dark" />
            </span>
            <span className={`absolute inset-0 motion-safe:animate-pulse-ba ${pausedUnlessLit}`}>
              <span className="absolute inset-y-0 left-1/2 w-16 -translate-x-1/2 bg-ink-resurrecting-dark" />
            </span>
          </span>
        </span>
        <Key
          ground="bench"
          disabled={blocked !== null}
          onClick={() => void merge()}
          className="relative z-10 max-w-full"
          legend={
            <>
              <LeverGlyph pulled={lit} />
              <span className="text-center leading-4">Initiate Merge Ritual</span>
            </>
          }
        />
      </div>

      <p className="flex items-start gap-2 text-base leading-6">
        <NoteGlyph className="mt-1 size-4" />
        <span>
          {blocked ?? (waiting === 0 ? 'Both signals are up. Nothing is waiting to merge.' : `Both signals are up. ${opsText(waiting)} will merge.`)}
        </span>
      </p>
      {notice === null ? null : (
        <p role="alert" className="text-base leading-6">
          {notice}
        </p>
      )}
    </div>
  );
}
