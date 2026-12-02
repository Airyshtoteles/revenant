import type { ConnectionSoulState } from '@revenant/core';

// The three Connection_Soul_States as shape plus label. Round marks are connection states.
// Paper: a printed mark. Dark: a lamp, with a halo for Alive and a breathing halo for Resurrecting.
// Undead is a hollow ring with no halo.

export type Surface = 'paper' | 'dark';

const INK: Readonly<Record<Surface, Readonly<Record<ConnectionSoulState, string>>>> = {
  paper: {
    alive: 'text-ink-alive-paper',
    undead: 'text-ink-undead-paper',
    resurrecting: 'text-ink-resurrecting-paper',
  },
  dark: {
    alive: 'text-ink-alive-dark',
    undead: 'text-ink-undead-dark',
    resurrecting: 'text-ink-resurrecting-dark',
  },
};

const HALO: Readonly<Record<ConnectionSoulState, string>> = {
  alive: 'bg-current opacity-40 blur-sm',
  undead: 'hidden',
  resurrecting: 'bg-current opacity-40 blur-sm motion-safe:animate-halo-breathe',
};

export const STATE_WORD: Readonly<Record<ConnectionSoulState, string>> = {
  alive: 'Alive',
  undead: 'Undead',
  resurrecting: 'Resurrecting',
};

const STATE_DETAIL: Readonly<Record<ConnectionSoulState, string>> = {
  alive: 'online',
  undead: 'offline',
  resurrecting: 'syncing',
};

/** "Alive · online", "Resurrecting · syncing", and "Undead · 3 local ops" (or "Undead · offline" with none waiting). */
export function soulLabel(state: ConnectionSoulState, pendingOps: number): string {
  if (state === 'undead' && pendingOps > 0) {
    return `${STATE_WORD.undead} \u00B7 ${pendingOps} local ${pendingOps === 1 ? 'op' : 'ops'}`;
  }
  return `${STATE_WORD[state]} \u00B7 ${STATE_DETAIL[state]}`;
}

function Shape({ state }: { state: ConnectionSoulState }) {
  return (
    <svg aria-hidden="true" className="relative block size-4" viewBox="0 0 16 16">
      {state === 'alive' ? <circle cx={8} cy={8} r={6} fill="currentColor" /> : null}
      {state === 'undead' ? <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={2} /> : null}
      {state === 'resurrecting' ? (
        <>
          <path d="M2 8a6 6 0 0 0 12 0z" fill="currentColor" />
          <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={2} />
        </>
      ) : null}
    </svg>
  );
}

interface SoulMarkProps {
  state: ConnectionSoulState;
  surface: Surface;
  label: string;
}

export function SoulMark({ state, surface, label }: SoulMarkProps) {
  return (
    <span className={`inline-flex items-center gap-2 ${INK[surface][state]}`}>
      {/* The shape sits in a 16 px box. The halo is a second layer behind it, 8 px from the label. */}
      <span className="relative block size-4 shrink-0">
        {surface === 'dark' ? <span aria-hidden="true" className={`absolute inset-0 rounded-full ${HALO[state]}`} /> : null}
        <Shape state={state} />
      </span>
      <span className="font-sans text-xs font-medium tracking-widest uppercase">{label}</span>
    </span>
  );
}
