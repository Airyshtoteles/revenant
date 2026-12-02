// Drawn glyphs. Every one is an aria-hidden inline SVG that takes its color from the text ink, and
// sits beside a text label or inside a button that has an aria-label.

interface GlyphProps {
  className?: string;
}

const BASE = 'block shrink-0';

export function BackspaceGlyph({ className = 'size-6' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d="M9 5h11v14H9l-6-7z" strokeLinejoin="miter" />
      <path d="M13 9l5 6M18 9l-5 6" />
    </svg>
  );
}

/** The Conflict diamond. Filled for a seal, outlined for a small mark beside a field. */
export function DiamondGlyph({ className = 'size-4', filled = true }: GlyphProps & { filled?: boolean }) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path d="M12 2l10 10-10 10L2 12z" fill={filled ? 'currentColor' : 'none'} strokeLinejoin="miter" />
      {filled ? null : <path d="M12 8v5M12 16v1" />}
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

export function CaretGlyph({ className = 'size-4', open }: GlyphProps & { open: boolean }) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
      <path d={open ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} strokeLinejoin="miter" />
    </svg>
  );
}

/** Ledger mark of the app icon: a frame with ruled lines and an amount column. */
export function LedgerMark({ className = 'size-8' }: GlyphProps) {
  return (
    <svg aria-hidden="true" className={`${BASE} ${className}`} viewBox="0 0 32 32" fill="none" stroke="currentColor">
      <rect x={5} y={5} width={22} height={22} strokeWidth={2} />
      <path d="M6 11.5h20M6 16.5h20M6 21.5h20M19.5 6v20" strokeWidth={1} />
    </svg>
  );
}
