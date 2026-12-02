// Serrated tear edge of a receipt slip, drawn as one SVG polyline in the current text ink at the
// steering's rule opacity. The geometry is in CSS px at a 320 px slip; on other widths the teeth
// stretch with the slip, and `vectorEffect` keeps the stroke at 1 px.

const SLIP_WIDTH = 320;
const TOOTH_PITCH = 8;
const TOOTH_DEPTH = 4;

export type TearSide = 'top' | 'bottom';

// Zigzag tear line: valleys sit on the slip edge and meet its side rules, teeth point outward.
function tearPoints(side: TearSide): string {
  const inner = side === 'top' ? TOOTH_DEPTH : 0;
  const outer = side === 'top' ? 0 : TOOTH_DEPTH;
  const points: string[] = [];
  for (let x = 0; x <= SLIP_WIDTH; x += TOOTH_PITCH / 2) {
    // Pull the two end points onto the centers of the 1 px side rules.
    const px = Math.min(Math.max(x, 0.5), SLIP_WIDTH - 0.5);
    points.push(`${px},${x % TOOTH_PITCH === 0 ? inner : outer}`);
  }
  return points.join(' ');
}

const TEAR_POINTS: Readonly<Record<TearSide, string>> = {
  top: tearPoints('top'),
  bottom: tearPoints('bottom'),
};

export function TearEdge({ side }: { side: TearSide }) {
  return (
    <svg
      aria-hidden="true"
      className="block h-1 w-full shrink-0 overflow-visible"
      viewBox={`0 0 ${SLIP_WIDTH} ${TOOTH_DEPTH}`}
      preserveAspectRatio="none"
    >
      <polyline
        points={TEAR_POINTS[side]}
        fill="none"
        stroke="currentColor"
        strokeOpacity={0.3}
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
