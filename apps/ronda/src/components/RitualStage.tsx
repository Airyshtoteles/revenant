import { useState } from 'react';
import type { DevicePeerId } from '@revenant/core';
import { attempt, setSignal } from '../commands';
import { PEER_IDS, PEER_NAME } from '../format';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { Conduit } from './Conduit';
import { LadyWraith } from './FolkloreArt';
import { Radio } from './Radio';
import { SignalLever } from './SignalLever';
import { soulLabel, SoulMark } from './SoulMark';
import { VerdictPlates } from './VerdictPlates';

// The Ritual Stage: a dark workbench holding two simulated handsets side by side with the conduit
// and the conflict verdict plates between them. At least 1024 px wide it fits; on narrower screens
// the stage scrolls sideways, and the handsets never stack or shrink.

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

/**
 * One handset in its bay: the nameplate and the Signal switch above, then the device frame, and below
 * it the state lamp and pending count. The switch is at the top so it stays in view whatever the height.
 * The frame is tall enough for the whole patrol board: six 48 px posts, never clipped mid-row. Header 60,
 * state 65 with a pending line (89 with a notice), telegraph 128, board 344: 597 to 621 px, so 39 rem (624 px).
 */
function HandsetBay({ peer }: { peer: DevicePeerId }) {
  const snapshot = useEngineSnapshot();
  const [notice, setNotice] = useState<string | null>(null);
  const self = snapshot.peers[peer];

  return (
    <div className="flex w-90 shrink-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-xs border border-ink-aluminum/30 px-2 py-1 ${ETCH}`}>{PEER_NAME[peer]}</span>
        <span className="font-mono text-xs">{peer}</span>
      </div>

      <SignalLever
        peer={peer}
        up={self.soulState !== 'undead'}
        lockedReason={snapshot.mergeRitualInProgress ? 'Merge running' : null}
        onToggle={(nextUp) => {
          void attempt(() => setSignal(peer, nextUp)).then(setNotice);
        }}
      />
      {notice === null ? null : (
        <p role="alert" className="text-base leading-6">
          {notice}
        </p>
      )}

      <div className="h-[clamp(39rem,calc(100dvh-16rem),46rem)] overflow-hidden rounded-sm border border-ink-aluminum/30">
        <Radio peer={peer} layout="device" />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <SoulMark state={self.soulState} label={soulLabel(self.soulState, self.pendingOpsCount)} />
        <p className="flex items-baseline gap-2 text-base">
          <span className={ETCH}>Pending</span>
          <data value={self.pendingOpsCount} className="text-base font-medium">
            {self.pendingOpsCount}
          </data>
        </p>
      </div>
    </div>
  );
}

export function RitualStage() {
  const snapshot = useEngineSnapshot();
  // The Lady Wraith materializes behind the conduit while a Merge Ritual runs, and while both handsets
  // are Undead at once.
  const bothUndead = PEER_IDS.every((peer) => snapshot.peers[peer].soulState === 'undead');

  return (
    <div className="flex-1 overflow-x-auto bg-surface-workbench text-ink-aluminum">
      <div className="mx-auto flex w-max min-w-full justify-center px-3 py-4">
        <div className="flex items-start gap-3">
          <HandsetBay peer="device-a" />
          <div className="relative flex w-64 shrink-0 flex-col gap-6">
            <LadyWraith shown={snapshot.mergeRitualInProgress || bothUndead} />
            <h1 className={`relative z-10 self-center rounded-xs border border-ink-aluminum/30 px-2 py-1 text-center ${ETCH}`}>Simulated 2-Device Workbench</h1>
            <div className="relative z-10 mt-24">
              <Conduit />
            </div>
            <section aria-label="Conflict audit" className="relative z-10 flex flex-col gap-3">
              <h2 className={`${ETCH} font-sans`}>Conflict audit</h2>
              <VerdictPlates
                records={snapshot.conflictAuditLog}
                posts={snapshot.peers['device-a'].checkpoints}
                emptyText="No conflicts on record. Load the conflict demo, raise both signal levers, then merge."
              />
            </section>
          </div>
          <HandsetBay peer="device-b" />
        </div>
      </div>
    </div>
  );
}
