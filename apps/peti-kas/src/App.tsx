// Phase 1 placeholder: a cash slip lying on the paper surface (ui-craft steering, Peti Kas surface).
// The slip prints the app name, the subtitle, and one live count line read from the engine snapshot
// (design DD-13). Text inherits the carbon base ink from `html`. The slip outline and rules are drawn
// in that ink at the steering's hairline opacities; the tear edges and the blank ledger are aria-hidden.

import { useEngineSnapshot } from './useEngineSnapshot';

// Tear edge geometry in CSS px at the slip's full width (`max-w-xs`, 320 px). On narrower screens
// the edge stretches with the slip, and `vectorEffect` keeps its stroke at 1 px.
const SLIP_WIDTH = 320;
const TOOTH_PITCH = 8;
const TOOTH_DEPTH = 4;

const BLANK_LEDGER_LINES = ['line-1', 'line-2', 'line-3'] as const;

type TearSide = 'top' | 'bottom';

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

function TearEdge({ side }: { side: TearSide }) {
  return (
    <svg
      aria-hidden="true"
      className="block h-1 w-full overflow-visible"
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

// Printed slip mark, echoing the app icon: a ledger frame with ruled lines and an amount column.
function LedgerMark() {
  return (
    <svg aria-hidden="true" className="block size-8" viewBox="0 0 32 32" fill="none" stroke="currentColor">
      <rect x={5} y={5} width={22} height={22} strokeWidth={2} />
      <path d="M6 11.5h20M6 16.5h20M6 21.5h20M19.5 6v20" strokeWidth={1} />
    </svg>
  );
}

export default function App() {
  const snapshot = useEngineSnapshot();
  // Handset A is device-a. Its replica holds every ledger line it knows, written on either handset.
  const ledgerLineCount = snapshot.peers['device-a'].ledgerEntries.length;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-xs">
        <TearEdge side="top" />
        <div className="border-x border-current/30">
          <header className="flex flex-col items-center px-6 py-8 text-center">
            <LedgerMark />
            <h1 className="mt-4 text-4xl font-semibold">Peti Kas</h1>
            <p className="mt-1 text-xs font-medium tracking-widest text-balance uppercase">Offline Night-Market Cashbox</p>
          </header>
          {/* Count line, printed as the slip's first ruled 48 px line. The `<data>` figure is set in index.css.
              The row is the flex container, so the sentence keeps its spaces around the figure. */}
          <div className="flex min-h-12 items-center border-t border-current/15 px-4">
            <p>
              Handset A holds <data value={ledgerLineCount} className="font-medium">{ledgerLineCount}</data> ledger lines.
            </p>
          </div>
          {/* Blank ledger: 48 px ruled lines, the amount column rule, and the double rule above the total line. */}
          <div aria-hidden="true" className="relative">
            {BLANK_LEDGER_LINES.map((line) => (
              <div key={line} className="h-12 border-t border-current/15" />
            ))}
            <div className="h-1 border-y border-current" />
            <div className="h-12" />
            <div className="absolute inset-y-0 right-24 border-l border-current/30" />
          </div>
        </div>
        <TearEdge side="bottom" />
      </div>
    </main>
  );
}
