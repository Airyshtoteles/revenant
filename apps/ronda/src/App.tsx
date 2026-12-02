// Ronda placeholder: the enamel faceplate of a field radio (Tactile Field Instrument).
// Seams, highlights, rivets, the nameplate rule, and the speaker grille are aria-hidden
// decoration in the inherited ink-aluminum at reduced opacity. The heading, the subtitle, and
// the count line keep the full base ink.

import { useEngineSnapshot } from './useEngineSnapshot';

const GRILLE_SLOTS = Array.from({ length: 16 }, (_, index) => index);

export function App() {
  // Handset A is device-a. The count is read from the engine snapshot on every render.
  const snapshot = useEngineSnapshot();
  const postCount = snapshot.peers['device-a'].checkpoints.length;

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-12">
      <div className="relative w-full max-w-sm">
        {/* Faceplate frame: etched seam, top highlight, and corner rivets. */}
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-sm border border-current/12" />
        <span aria-hidden="true" className="pointer-events-none absolute inset-x-1 top-px border-t border-current/8" />
        <span aria-hidden="true" className="pointer-events-none absolute left-2 top-2 size-2 rounded-full border border-current/30" />
        <span aria-hidden="true" className="pointer-events-none absolute right-2 top-2 size-2 rounded-full border border-current/30" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2 left-2 size-2 rounded-full border border-current/30" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-2 right-2 size-2 rounded-full border border-current/30" />

        <div className="flex flex-col gap-4 p-6">
          <h1 className="text-4xl font-semibold leading-none">Ronda</h1>
          {/* Etched nameplate: a 1 px rule at 30% opacity with a 2 px radius around the subtitle. */}
          <div className="relative px-3 py-2">
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-xs border border-current/30" />
            <p className="text-xs font-medium uppercase tracking-widest text-balance">Offline Neighborhood Night-Watch Log</p>
          </div>
        </div>

        {/* Telegraph strip: a recessed channel between two etched seams (its own and the grille's).
            It carries no highlight, so it sits below the raised panels, and holds one 24 px line.
            The figure is a <data> element, which index.css sets in IBM Plex Mono with tabular digits;
            leading-none keeps the monospace face from growing the line box past 24 px. */}
        <div className="border-t border-current/12 px-6 py-3">
          <p className="text-base">
            Handset A holds <data className="font-medium leading-none" value={postCount}>{postCount}</data> patrol posts.
          </p>
        </div>

        {/* Speaker grille module, divided from the telegraph strip by an etched seam. */}
        <div aria-hidden="true" className="relative flex justify-between border-t border-current/12 p-6">
          <span className="pointer-events-none absolute inset-x-px top-0 border-t border-current/8" />
          {GRILLE_SLOTS.map((slot) => (
            <span key={slot} className="h-12 w-2 rounded-sm border border-current/12" />
          ))}
        </div>
      </div>
    </main>
  );
}
