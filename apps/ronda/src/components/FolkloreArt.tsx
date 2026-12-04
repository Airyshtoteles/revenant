// Folklore art: three woodcut figures, keyed to transparent PNGs in public/assets. They are decoration,
// so every one is aria-hidden with no alt text, and none is the only carrier of a state. Ronda is a dark
// surface, so each figure is inverted: the carbon woodcut ink becomes crisp etched aluminum, at the 85%
// level of the radio's own labels.

const ART = {
  wraith: '/assets/wraith.png',
  prowler: '/assets/prowler.png',
  ladyWraith: '/assets/lady-wraith.png',
} as const;

// Fetch the figures at load, so a stamp never waits for the network the first time it lands.
if (typeof Image !== 'undefined') {
  for (const source of Object.values(ART)) {
    new Image().src = source;
  }
}

function Figure({ source, className }: { source: string; className: string }) {
  return (
    <img src={source} alt="" aria-hidden="true" draggable={false} decoding="async" className={`pointer-events-none select-none ${className}`} />
  );
}

/** The Night Prowler as a small mark beside an Alert row or a conflict verdict plate. */
export function ProwlerMark({ className = 'h-8' }: { className?: string }) {
  return <Figure source={ART.prowler} className={`w-auto shrink-0 invert opacity-85 ${className}`} />;
}

/**
 * One 2 s intruder stamp when an Alert is logged on a post. A new `stampKey` replays it, and 0 shows
 * nothing. The parent must be `relative`. Reduced motion hides it: the Alert plate carries the news.
 */
export function ProwlerStamp({ stampKey }: { stampKey: number }) {
  if (stampKey === 0) return null;
  return (
    <Figure
      key={stampKey}
      source={ART.prowler}
      className="absolute top-1/2 left-1/2 z-40 h-40 w-auto -translate-x-1/2 -translate-y-1/2 invert opacity-85 motion-reduce:hidden motion-safe:animate-intruder"
    />
  );
}

/**
 * The Lantern Watch Wraith in a handset's header while that handset is Undead. It fades in over 1.8 s
 * with a slow drift when the signal drops, then rests. The parent must be `relative`.
 */
export function Wraith({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return <Figure source={ART.wraith} className="absolute top-1 right-3 z-10 h-12 w-auto invert opacity-85 motion-safe:animate-apparition" />;
}

/**
 * The Lady Wraith behind the conduit while a Merge Ritual runs, and while both handsets are Undead,
 * materializing over 1.6 s. She rests at 30%, so the text over her keeps its contrast. The parent must
 * be `relative`.
 */
export function LadyWraith({ shown }: { shown: boolean }) {
  if (!shown) return null;
  return (
    <Figure
      source={ART.ladyWraith}
      className="absolute top-0 left-1/2 z-0 h-136 max-h-full w-auto -translate-x-1/2 invert opacity-30 motion-safe:animate-materialize"
    />
  );
}
