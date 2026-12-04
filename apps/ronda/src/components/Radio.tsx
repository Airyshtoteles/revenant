import { useEffect, useRef, useState } from 'react';
import type { DevicePeerId } from '@revenant/core';
import { attempt, mergeBlock, runMerge, setSignal } from '../commands';
import { PEER_IDS, PEER_NAME } from '../format';
import { playCue } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { Rivets, TopHighlight } from './Faceplate';
import { ProwlerStamp, Wraith } from './FolkloreArt';
import { NoteGlyph, RadioMark } from './Glyphs';
import { Key } from './Key';
import { KeyHint } from './KeyHint';
import { PatrolBoard } from './PatrolBoard';
import { SignalLever } from './SignalLever';
import { soulLabel, SoulMark } from './SoulMark';
import { TelegraphLog } from './TelegraphLog';
import { VerdictPlates } from './VerdictPlates';

// One night-watch radio on the Ronda surface: a matte slate-iron faceplate with the nameplate, the
// Signal switch, the state lamp, the telegraph tape, and the patrol board. `page` is the phone layout:
// one column that scrolls with the page, the patrol board low on the screen within thumb reach.
// `device` is a fixed-height screen inside a device frame on the Ritual Stage. Its telegraph tape is a
// fixed four lines and its patrol board is never shortened, so all six posts always show whole.

export type RadioLayout = 'page' | 'device';

const LAYOUT: Readonly<Record<RadioLayout, { readonly outer: string; readonly title: string }>> = {
  page: {
    outer: 'mx-auto flex w-full max-w-90 flex-1 flex-col border-x border-ink-aluminum/12',
    title: 'text-3xl leading-9',
  },
  device: {
    outer: 'h-full w-full overflow-y-auto',
    title: 'text-2xl leading-8',
  },
};

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

interface RadioProps {
  peer: DevicePeerId;
  layout: RadioLayout;
}

export function Radio({ peer, layout }: RadioProps) {
  const snapshot = useEngineSnapshot();
  const [notice, setNotice] = useState<string | null>(null);
  // The Night Prowler stamps in for 2 s when an Alert is logged on one of this radio's posts.
  const [prowlerKey, setProwlerKey] = useState(0);

  const self = snapshot.peers[peer];
  const undead = self.soulState === 'undead';
  // The Lantern Watch Wraith appears with a whisper when this handset drops to Undead.
  const wasUndead = useRef(undead);
  useEffect(() => {
    if (undead && !wasUndead.current) playCue('whisper');
    wasUndead.current = undead;
  }, [undead]);

  const conflictedIds = new Set(
    snapshot.conflictAuditLog.filter((record) => record.entityType === 'patrol-checkpoint').map((record) => record.entityId),
  );
  const anyPending = PEER_IDS.some((id) => snapshot.peers[id].pendingOpsCount > 0);
  const blocked = mergeBlock(snapshot);
  const look = LAYOUT[layout];
  const Title = layout === 'page' ? 'h1' : 'h2';

  const moveSignal = async (nextUp: boolean): Promise<void> => {
    setNotice(await attempt(() => setSignal(peer, nextUp)));
  };

  const merge = async (): Promise<void> => {
    playCue('thud');
    setNotice(await attempt(runMerge));
  };

  return (
    <section aria-label={`${PEER_NAME[peer]} night-watch radio`} className={`bg-surface-slate-iron text-ink-aluminum ${look.outer}`}>
      <div className="relative flex min-h-full flex-1 flex-col">
        {/* Undead grain: one static noise tile in the Undead ink at 6%, fading in over 300 ms. */}
        <div
          aria-hidden="true"
          className={`undead-grain pointer-events-none absolute inset-0 z-30 motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out ${
            undead ? 'opacity-[0.06]' : 'opacity-0'
          }`}
        />
        <ProwlerStamp stampKey={prowlerKey} />

        <header className="relative px-4 pt-4 pb-3">
          <TopHighlight />
          <Rivets />
          <Wraith shown={undead} />
          <div className="flex items-center gap-3 px-2">
            <RadioMark />
            <Title className={`font-serif font-semibold ${look.title}`}>Ronda</Title>
          </div>
          {layout === 'page' ? (
            <p className={`mt-2 ml-2 inline-block rounded-xs border border-ink-aluminum/30 px-2 py-1 ${ETCH}`}>Offline Neighborhood Night-Watch Log</p>
          ) : null}
        </header>

        {/* The Signal switch sits right under the title on the phone layout, so it is in view after the
            demo loads. The Ritual Stage puts the same switch above each device frame. */}
        {layout === 'page' ? (
          <div className="border-t border-ink-aluminum/12 px-4 py-2">
            <SignalLever
              peer={peer}
              up={!undead}
              lockedReason={snapshot.mergeRitualInProgress ? 'Merge running' : null}
              onToggle={(nextUp) => void moveSignal(nextUp)}
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1 border-t border-ink-aluminum/12 px-4 py-2">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <SoulMark state={self.soulState} label={soulLabel(self.soulState, self.pendingOpsCount)} />
          </div>
          {self.pendingOpsCount > 0 && self.soulState === 'alive' ? (
            <p className="text-base leading-6">
              {self.pendingOpsCount} {self.pendingOpsCount === 1 ? 'change' : 'changes'} waiting to merge
            </p>
          ) : null}
          {layout === 'page' && anyPending ? (
            <div className="flex items-center gap-2 pt-1">
              <Key
                aria-keyshortcuts="Alt+M"
                legend={
                  <>
                    Merge
                    <KeyHint keys="Alt+M" />
                  </>
                }
                disabled={blocked !== null}
                onClick={() => void merge()}
              />
              {blocked === null ? null : (
                <p className="flex items-center gap-1 text-base leading-5">
                  <NoteGlyph />
                  {blocked}
                  {blocked.includes('Handset B') ? ' Open the Ritual Stage.' : ''}
                </p>
              )}
            </div>
          ) : null}
          {notice === null ? null : (
            <p role="alert" className="flex items-center gap-2 text-base leading-6">
              <NoteGlyph />
              {notice}
            </p>
          )}
        </div>

        <section aria-label="Telegraph" className="flex flex-col">
          <h2 className={`px-4 py-2 ${ETCH} font-sans`}>Telegraph log</h2>
          <TelegraphLog peer={peer} compact={layout === 'device'} />
        </section>

        <section aria-label="Patrol board" className="relative flex shrink-0 flex-col">
          <TopHighlight />
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-2">
            <h2 className={`${ETCH} font-sans`}>Patrol board</h2>
            <p className="text-base leading-6">Tap a post to log a check-in.</p>
          </div>
          <PatrolBoard peer={peer} posts={self.checkpoints} conflictedIds={conflictedIds} onAlert={() => setProwlerKey((key) => key + 1)} />
        </section>

        {layout === 'page' && snapshot.conflictAuditLog.length > 0 ? (
          <section aria-label="Conflict audit" className="flex flex-col gap-3 border-t border-ink-aluminum/12 px-4 py-4">
            <h2 className={`${ETCH} font-sans`}>Conflict audit</h2>
            <VerdictPlates records={snapshot.conflictAuditLog} posts={self.checkpoints} />
          </section>
        ) : null}
      </div>
    </section>
  );
}
