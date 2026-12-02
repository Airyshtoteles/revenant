import type { CheckpointStatus } from '@revenant/core';
import { STATUS_LABEL } from '../format';
import { CheckGlyph, ExclaimGlyph } from './Glyphs';

// Checkpoint statuses are not connection states, so they use no state ink: everything here is drawn
// in aluminum, and the marks are squares. Unvisited is a dim recessed lamp glass. Clear is a lit
// lamp: a drawn check in a square, with a steady glow that warms over 200 ms and cools over 300 ms
// (opacity only, never a blink). Alert is the inverted aluminum plate, the only aluminum fill, with
// a drawn exclamation bar and the word. Alert never uses crimson; crimson belongs to Conflict.

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

export function CheckpointMark({ status }: { status: CheckpointStatus }) {
  if (status === 'alert') {
    return (
      <span className="inline-flex items-center gap-2 rounded-xs bg-ink-aluminum px-2 py-1 text-surface-slate-iron">
        <ExclaimGlyph />
        <span className={ETCH}>{STATUS_LABEL.alert}</span>
      </span>
    );
  }

  const clear = status === 'clear';
  return (
    <span className="inline-flex items-center gap-2">
      {/* The glow is a layer behind the glass, the size of the glass, so it reaches 8 px at most: the label stays clear of it. */}
      <span className="relative block size-6 shrink-0">
        <span
          aria-hidden="true"
          className={`absolute inset-0 rounded-xs bg-ink-aluminum blur-sm motion-safe:transition-opacity motion-safe:ease-out ${
            clear ? 'opacity-20 motion-safe:duration-200' : 'opacity-0 motion-safe:duration-300'
          }`}
        />
        <span
          aria-hidden="true"
          className={`relative flex size-6 items-center justify-center rounded-xs border ${
            clear ? 'border-ink-aluminum' : 'border-ink-aluminum/30 bg-surface-workbench'
          }`}
        >
          {clear ? <CheckGlyph /> : null}
        </span>
      </span>
      <span className={ETCH}>{STATUS_LABEL[status]}</span>
    </span>
  );
}
