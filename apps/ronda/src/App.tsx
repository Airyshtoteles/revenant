// Ronda, the Offline Neighborhood Night-Watch Log. This file only chooses the view; every section
// lives in src/components. The Single Handset view is a phone-width field radio for Handset A. The
// Ritual Stage view shows both simulated handsets with the merge conduit and the conflict verdict
// plates between them. All state comes from the engine snapshot (src/useEngineSnapshot.ts); nothing
// here merges data.

import { useState } from 'react';
import type { DevicePeerId } from '@revenant/core';
import { InstrumentBar } from './components/InstrumentBar';
import type { ViewMode } from './components/InstrumentBar';
import { Radio } from './components/Radio';
import { RitualStage } from './components/RitualStage';
import { StatusAnnouncer } from './components/StatusAnnouncer';

// Module-level lists keep one identity, so the announcer's effect does not rerun on every render.
const SINGLE_VIEW_PEERS: readonly DevicePeerId[] = ['device-a'];
const STAGE_VIEW_PEERS: readonly DevicePeerId[] = ['device-a', 'device-b'];

export function App() {
  const [mode, setMode] = useState<ViewMode>('single');

  return (
    <div className="flex min-h-dvh flex-col">
      <InstrumentBar mode={mode} onModeChange={setMode} />
      <main aria-label="Ronda, Offline Neighborhood Night-Watch Log" className="flex flex-1 flex-col">
        {mode === 'single' ? <Radio peer="device-a" layout="page" /> : <RitualStage />}
      </main>
      <StatusAnnouncer peers={mode === 'single' ? SINGLE_VIEW_PEERS : STAGE_VIEW_PEERS} />
    </div>
  );
}
