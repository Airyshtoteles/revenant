import { useEffect, useRef, useState } from 'react';
import type { DevicePeerId } from '@revenant/core';
import { attempt, mergeBlock, runMerge, setSignal } from '../commands';
import { formatRupiah, ledgerBalance, PEER_IDS, PEER_NAME } from '../format';
import { playCue } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { useKeypad } from '../useKeypad';
import { AuditSlips } from './AuditSlips';
import { LedgerMark, NoteGlyph } from './Glyphs';
import { GremlinStamp } from './FolkloreArt';
import { Key } from './Key';
import { KeyHint } from './KeyHint';
import { Keypad } from './Keypad';
import { Ledger } from './Ledger';
import { SignalLever } from './SignalLever';
import { soulLabel, SoulMark } from './SoulMark';
import { TearEdge } from './TearEdge';

// One handset screen on the Peti Kas surface: the cash slip (header, state, ledger, pinned balance)
// over the keypad. `page` is the phone layout: one column, the page scrolls, and the balance and
// keypad dock at the bottom of the viewport. `device` is a fixed-height screen inside a device
// frame on the Ritual Stage: the ledger scrolls and the keypad stays docked.

export type HandsetLayout = 'page' | 'device';

interface LayoutLook {
  readonly root: string;
  readonly header: string;
  readonly status: string;
  readonly ledger: string;
  readonly dock: string;
  readonly balance: string;
  readonly title: string;
}

// The device screen is compact (no tagline, a shorter state row, a tighter dock with 48 px keys) so the
// ledger keeps room for three or four 48 px rows above the pinned balance.
const LAYOUT: Readonly<Record<HandsetLayout, LayoutLook>> = {
  page: {
    root: 'mx-auto w-full max-w-90 flex-1 border-x border-ink-carbon/30',
    header: 'px-4 pt-3 pb-2',
    status: 'min-h-11 py-2',
    ledger: '',
    dock: 'sticky bottom-0 z-20 px-4 pt-2 pb-3',
    balance: 'mb-2',
    title: 'text-3xl leading-9',
  },
  device: {
    root: 'h-full w-full',
    header: 'px-4 pt-2 pb-1',
    status: 'py-1',
    ledger: 'min-h-0 flex-1 overflow-y-auto',
    dock: 'shrink-0 px-4 pt-1 pb-2',
    balance: 'mb-1',
    title: 'text-2xl leading-8',
  },
};

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

interface HandsetProps {
  peer: DevicePeerId;
  layout: HandsetLayout;
}

export function Handset({ peer, layout }: HandsetProps) {
  const snapshot = useEngineSnapshot();
  const pad = useKeypad(peer);
  const root = useRef<HTMLElement>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The Coin-Snatcher Gremlin slams onto this slip when a line is voided and when this handset drops to Undead.
  const [stampKey, setStampKey] = useState(0);

  const self = snapshot.peers[peer];
  const undead = self.soulState === 'undead';
  const wasUndead = useRef(undead);
  useEffect(() => {
    if (undead && !wasUndead.current) setStampKey((key) => key + 1);
    wasUndead.current = undead;
  }, [undead]);
  const conflictedIds = new Set(
    snapshot.conflictAuditLog.filter((record) => record.entityType === 'ledger-entry').map((record) => record.entityId),
  );
  const converged = PEER_IDS.every((id) => snapshot.peers[id].pendingOpsCount === 0) && !snapshot.mergeRitualInProgress;
  const anyPending = PEER_IDS.some((id) => snapshot.peers[id].pendingOpsCount > 0);
  const blocked = mergeBlock(snapshot);
  const look = LAYOUT[layout];
  const Title = layout === 'page' ? 'h1' : 'h2';

  // The phone layout takes keyboard digits at once; the stage takes them in the handset last touched.
  useEffect(() => {
    if (layout === 'page') root.current?.focus({ preventScroll: true });
  }, [layout]);

  const moveSignal = async (nextUp: boolean): Promise<void> => {
    setNotice(await attempt(() => setSignal(peer, nextUp)));
  };

  const merge = async (): Promise<void> => {
    playCue('thud');
    setNotice(await attempt(runMerge));
  };

  return (
    <section
      ref={root}
      aria-label={`${PEER_NAME[peer]} cash slip`}
      tabIndex={-1}
      onKeyDown={pad.handleKey}
      onPointerDown={(event) => {
        const target = event.target;
        if (target instanceof Element && target.closest('button, input, a, [role="radio"], [role="switch"]') === null) {
          root.current?.focus({ preventScroll: true });
        }
      }}
      className={`surface-paper relative flex flex-col bg-surface-paper text-ink-carbon ${look.root}`}
    >
      {/* Undead grain: one static noise tile in the Undead ink at 6%, fading in over 300 ms. */}
      <div
        aria-hidden="true"
        className={`undead-grain pointer-events-none absolute inset-0 z-30 motion-safe:transition-opacity motion-safe:duration-300 motion-safe:ease-out ${
          undead ? 'opacity-[0.06]' : 'opacity-0'
        }`}
      />

      <GremlinStamp stampKey={stampKey} />

      <TearEdge side="top" />
      <header className={look.header}>
        <div className="flex items-center gap-3">
          <LedgerMark />
          <Title className={`font-serif font-semibold ${look.title}`}>Peti Kas</Title>
        </div>
        {layout === 'page' ? <p className={`mt-1 ${ETCH}`}>Offline Night-Market Cashbox</p> : null}
      </header>

      {/* The Signal switch sits right under the title on the phone layout, so it is in view after the demo
          loads. The Ritual Stage puts the same switch above each device frame. */}
      {layout === 'page' ? (
        <div className="border-t border-ink-carbon/15 px-4 py-2">
          <SignalLever
            peer={peer}
            up={!undead}
            surface="paper"
            lockedReason={snapshot.mergeRitualInProgress ? 'Merge running' : null}
            onToggle={(nextUp) => void moveSignal(nextUp)}
          />
        </div>
      ) : null}

      <div className={`flex flex-col gap-1 border-t border-ink-carbon/15 px-4 ${look.status}`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <SoulMark state={self.soulState} surface="paper" label={soulLabel(self.soulState, self.pendingOpsCount)} />
        </div>
        {self.pendingOpsCount > 0 && self.soulState === 'alive' ? (
          <p className="text-base leading-6">
            {self.pendingOpsCount} {self.pendingOpsCount === 1 ? 'change' : 'changes'} waiting to merge
          </p>
        ) : null}
        {layout === 'page' && anyPending ? (
          <div className="flex items-center gap-2 pt-1">
            <Key
              size="plate"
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

      <div className={`border-t border-ink-carbon/15 ${look.ledger}`}>
        <Ledger
          peer={peer}
          entries={self.ledgerEntries}
          conflictedIds={conflictedIds}
          onVoided={() => setStampKey((key) => key + 1)}
        />
        {layout === 'page' && snapshot.conflictAuditLog.length > 0 ? (
          <section aria-label="Conflict audit" className="flex flex-col gap-3 px-4 py-4">
            <h2 className={ETCH}>Conflict audit</h2>
            <AuditSlips records={snapshot.conflictAuditLog} entries={self.ledgerEntries} surface="paper" />
          </section>
        ) : null}
      </div>

      <div className={`border-t-2 border-ink-carbon bg-surface-paper ${look.dock}`}>
        <div aria-hidden="true" className="mb-1 h-1 border-y border-ink-carbon" />
        <div className={`flex items-center justify-between gap-3 ${look.balance}`}>
          <p className={`flex flex-col leading-4 ${ETCH}`}>
            <span>Balance</span>
            <span>{converged ? 'Converged' : 'Local'}</span>
          </p>
          <data value={ledgerBalance(self.ledgerEntries)} className="text-[2rem] leading-10 font-medium whitespace-nowrap">
            {formatRupiah(ledgerBalance(self.ledgerEntries))}
          </data>
        </div>
        <Keypad pad={pad} compact={layout === 'device'} />
      </div>
    </section>
  );
}
