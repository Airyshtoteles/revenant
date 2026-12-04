import type { Surface } from './SoulMark';

// Folklore art: two woodcut figures, keyed to transparent PNGs in public/assets. They are decoration,
// so every one is aria-hidden with no alt text, and none is the only carrier of a state. On the paper
// surface the dark ink multiplies into the slip like a rubber stamp. On the dark surfaces the same ink
// is inverted to etched aluminum.

const ART = { gremlin: '/assets/gremlin.png', ladyWraith: '/assets/lady-wraith.png' } as const;

// Fetch both figures at load, so a stamp never waits for the network the first time it lands.
if (typeof Image !== 'undefined') {
  for (const source of Object.values(ART)) {
    new Image().src = source;
  }
}

const INK: Readonly<Record<Surface, string>> = {
  paper: 'mix-blend-multiply',
  dark: 'invert opacity-85',
};

function Figure({ source, className }: { source: string; className: string }) {
  return (
    <img src={source} alt="" aria-hidden="true" draggable={false} decoding="async" className={`pointer-events-none select-none ${className}`} />
  );
}

/** The Coin-Snatcher Gremlin as a small stamp beside a VOID line or a conflict slip. */
export function GremlinMark({ surface, className = 'h-6' }: { surface: Surface; className?: string }) {
  return <Figure source={ART.gremlin} className={`w-auto shrink-0 -rotate-6 ${INK[surface]} ${className}`} />;
}

/**
 * One 2 s slam of the gremlin across a paper slip, for a Void or a handset going Undead. A new
 * `stampKey` replays it, and 0 shows nothing. The image sits straight in the handset's stacking
 * context, so multiply reaches the paper below it. Reduced motion hides it: the Void stamp and the
 * state marks carry the news.
 */
export function GremlinStamp({ stampKey }: { stampKey: number }) {
  if (stampKey === 0) return null;
  return (
    <Figure
      key={stampKey}
      source={ART.gremlin}
      className="absolute top-1/2 left-1/2 z-40 h-52 w-auto -translate-x-1/2 -translate-y-1/2 mix-blend-multiply motion-reduce:hidden motion-safe:animate-gremlin-slam"
    />
  );
}

/**
 * The Lady Wraith behind the conduit while a Merge Ritual runs, materializing over 1.6 s. She rests at
 * 22% so the text over her keeps its contrast. The parent must be `relative`.
 */
export function LadyWraith({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return (
    <Figure
      source={ART.ladyWraith}
      className="absolute top-0 left-1/2 z-0 h-136 max-h-full w-auto -translate-x-1/2 invert opacity-[0.22] motion-safe:animate-materialize"
    />
  );
}
