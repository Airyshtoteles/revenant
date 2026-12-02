// Drawn glyphs. Every one is an aria-hidden inline SVG that takes its color from the text ink, and
// sits beside a text label or inside a button that has an aria-label.

interface GlyphProps {
  className?: string;
}

const BASE = 'block shrink-0';

/** The Conflict diamond. Round marks are connection states, squares are checkpoints, the diamond is Conflict. */
export function DiamondGlyph({ className = 'size-4' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path d="M12 2l10 10-10 10L2 12z" fill="currentColor" strokeLinejoin="miter" />
    </svg>
  );
}

export function SoundGlyph({ className = 'size-6', muted }: GlyphProps & { muted: boolean }) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M3 9h4l5-4v14l-5-4H3z" strokeLinejoin="miter" />
      {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />}
    </svg>
  );
}

/** A plain bar-and-dot mark for a sentence that says why a control cannot act. */
export function NoteGlyph({ className = 'size-4' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M12 3v11M12 19v2" />
    </svg>
  );
}

/** The drawn check of a clear checkpoint. */
export function CheckGlyph({ className = 'size-4' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5}>
      <path d="M5 12.5l4.5 4.5L19 7" strokeLinejoin="miter" />
    </svg>
  );
}

/** The drawn exclamation bar of the Alert plate. */
export function ExclaimGlyph({ className = 'size-4' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3}>
      <path d="M12 3v12M12 19v2" />
    </svg>
  );
}

/** A lever on its track: the knob sits at the top at rest and at the bottom while pulled. */
export function LeverGlyph({ className = 'size-5', pulled }: GlyphProps & { pulled: boolean }) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <rect x={9} y={2} width={6} height={20} />
      <rect x={6} y={pulled ? 12 : 4} width={12} height={6} />
    </svg>
  );
}

/** Mark of the app: a field radio with an antenna, a dial, and a speaker grille. */
export function RadioMark({ className = 'size-8' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 32 32" fill="none" stroke="currentColor">
      <rect x={3} y={11} width={26} height={17} strokeWidth={2} />
      <path d="M22 11l5-8" strokeWidth={2} />
      <path d="M7 17h9M7 21h9M7 25h9" strokeWidth={1} />
      <rect x={20} y={16} width={6} height={6} strokeWidth={1} />
    </svg>
  );
}
