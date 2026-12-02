// Enamel decoration. Seams, the top highlight, and rivets are aria-hidden and drawn in aluminum at the
// steering's low opacities. Depth comes from a 1 px top highlight, never from a shadow. Rivets are the
// only round decoration besides lamps and knobs.

const RIVET_SPOTS = ['top-1.5 left-1.5', 'top-1.5 right-1.5', 'bottom-1.5 left-1.5', 'bottom-1.5 right-1.5'] as const;

/** Four corner rivets of a plate. The plate must be `relative` and keep 12 px of padding clear of them. */
export function Rivets() {
  return (
    <>
      {RIVET_SPOTS.map((spot) => (
        <span key={spot} aria-hidden="true" className={`pointer-events-none absolute size-1.5 rounded-full border border-ink-aluminum/30 ${spot}`} />
      ))}
    </>
  );
}

/** The 1 px highlight along the top edge of a raised panel. The panel must be `relative`. */
export function TopHighlight() {
  return <span aria-hidden="true" className="pointer-events-none absolute inset-x-1 top-px border-t border-ink-aluminum/8" />;
}
