import { useState } from 'react';
import { attempt, loadConflictDemo, mergeBlock, resetSeed, runMerge } from '../commands';
import { playCue, setMuted, useSoundMuted } from '../sound';
import { useEngineSnapshot } from '../useEngineSnapshot';
import { useRitualShortcuts } from '../useRitualShortcuts';
import { NoteGlyph, SoundGlyph } from './Glyphs';
import { Key } from './Key';
import { KeyHint } from './KeyHint';
import { KiroBlueprintModal } from './KiroBlueprintModal';
import { RadioDial } from './RadioDial';

// The top instrument bar: the view dial (Single Handset or Ritual Stage), the demo keys, the /.Kiro
// Blueprint key, and the sound mute. It sits on the workbench surface, so it uses the dark inks. The
// ritual shortcuts (Alt+D demo, Alt+M merge, Alt+K blueprint) are wired here, beside the keys they press.

export type ViewMode = 'single' | 'stage';

const VIEW_OPTIONS: ReadonlyArray<{ readonly value: ViewMode; readonly label: string }> = [
  { value: 'single', label: 'Single Handset' },
  { value: 'stage', label: 'Ritual Stage' },
];

interface InstrumentBarProps {
  mode: ViewMode;
  onModeChange: (mode: ViewMode) => void;
}

export function InstrumentBar({ mode, onModeChange }: InstrumentBarProps) {
  const snapshot = useEngineSnapshot();
  const muted = useSoundMuted();
  const [notice, setNotice] = useState<string | null>(null);
  const [blueprintOpen, setBlueprintOpen] = useState(false);
  const busy = snapshot.mergeRitualInProgress;
  const mergeBlocked = mergeBlock(snapshot);

  const run = async (command: () => Promise<unknown>): Promise<void> => {
    playCue('thud');
    setNotice(await attempt(command));
  };

  // Alt+M merges only when both signals are alive; otherwise it says why, as the merge keys do.
  useRitualShortcuts({
    onDemo: () => {
      if (!busy) void run(loadConflictDemo);
    },
    onMerge: () => {
      if (mergeBlocked === null) void run(runMerge);
      else setNotice(mergeBlocked);
    },
    onBlueprint: () => setBlueprintOpen((open) => !open),
  });

  return (
    <>
      <header className="surface-dark border-b border-ink-aluminum/10 bg-surface-workbench text-ink-aluminum">
        {/* One wrapping row. On a phone the dial and Mute share the first line and the demo keys take the
            next; from 640 px up everything sits on one line with Mute at the far end. */}
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 px-4 py-3">
          <RadioDial
            label="View"
            options={VIEW_OPTIONS}
            value={mode}
            onChange={(next) => {
              playCue('clack');
              onModeChange(next);
            }}
            surface="dark"
          />
          <Key
            surface="dark"
            size="plate"
            aria-pressed={muted}
            aria-label="Mute sound"
            latched={muted}
            legend={
              <>
                <SoundGlyph muted={muted} className="size-5" />
                <span className="hidden sm:inline">Mute</span>
              </>
            }
            onClick={() => {
              setMuted(!muted);
              if (muted) playCue('clack');
            }}
            className="sm:order-last sm:ml-auto"
          />
          <Key
            surface="dark"
            size="plate"
            aria-keyshortcuts="Alt+D"
            legend={
              <>
                Load Conflict Demo
                <KeyHint keys="Alt+D" />
              </>
            }
            disabled={busy}
            onClick={() => void run(loadConflictDemo)}
          />
          <Key surface="dark" size="plate" legend="Reset Seed" disabled={busy} onClick={() => void run(resetSeed)} />
          <Key
            surface="dark"
            size="plate"
            aria-haspopup="dialog"
            aria-expanded={blueprintOpen}
            aria-keyshortcuts="Alt+K"
            legend={
              <>
                /.Kiro Blueprint
                <KeyHint keys="Alt+K" />
              </>
            }
            onClick={() => {
              playCue('clack');
              setBlueprintOpen(true);
            }}
          />
        </div>
        {busy || notice !== null ? (
          <p role="status" className="mx-auto flex max-w-6xl items-center gap-2 px-4 pb-3 text-base leading-6">
            <NoteGlyph />
            {busy ? 'A merge is running. Demo and reset wait for it to finish.' : notice}
          </p>
        ) : null}
      </header>
      <KiroBlueprintModal open={blueprintOpen} onClose={() => setBlueprintOpen(false)} />
    </>
  );
}
