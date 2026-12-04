import type { DevicePeerId } from '@revenant/core';
import { PEER_NAME } from '../format';
import { playCue } from '../sound';

// The Signal switch: a toggle in a housing, set near the top of each handset so it is the first
// control a judge sees after loading the demo. The knob is an outlined block that rides right while the
// signal is up, over a printed ring (Undead) at one end and a printed disc (Alive) at the other. The
// label states the state in words. It severs and restores one handset's signal; the housing is base
// ink, and only the small state lamp beside the words takes a state ink. Nothing fills with aluminum.

interface SignalLeverProps {
  peer: DevicePeerId;
  /** True while the signal is up (the handset is not undead). */
  up: boolean;
  /** A reason the switch cannot move now, or null. The reason prints inside the housing. */
  lockedReason: string | null;
  onToggle: (nextUp: boolean) => void;
}

export function SignalLever({ peer, up, lockedReason, onToggle }: SignalLeverProps) {
  const lamp = up ? 'text-ink-alive-dark' : 'text-ink-undead-dark';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={up}
      aria-label={`${PEER_NAME[peer]} signal`}
      disabled={lockedReason !== null}
      onClick={() => {
        playCue('clunk');
        onToggle(!up);
      }}
      className="flex min-h-14 w-full items-center gap-3 rounded-sm border-2 border-ink-aluminum px-3 py-1 text-left text-ink-aluminum disabled:border-dashed"
    >
      <span aria-hidden="true" className="relative block h-9 w-16 shrink-0 rounded-xs border-2 border-current">
        <svg className="absolute inset-y-0 left-1.5 my-auto block size-4" viewBox="0 0 16 16">
          <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={2} />
        </svg>
        <svg className="absolute inset-y-0 right-1.5 my-auto block size-4" viewBox="0 0 16 16">
          <circle cx={8} cy={8} r={6} fill="currentColor" />
        </svg>
        <span
          className={`absolute inset-y-0.5 left-0.5 block w-7 rounded-xs border-2 border-current bg-surface-slate-iron motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${
            up ? 'translate-x-7' : 'translate-x-0'
          }`}
        >
          <span className="absolute inset-y-1 left-1/2 block border-l-2 border-current" />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-center gap-2 font-sans text-base leading-5 font-medium tracking-wide uppercase">
          <svg aria-hidden="true" className={`block size-4 shrink-0 ${lamp}`} viewBox="0 0 16 16">
            {up ? (
              <circle cx={8} cy={8} r={6} fill="currentColor" />
            ) : (
              <circle cx={8} cy={8} r={5.5} fill="none" stroke="currentColor" strokeWidth={2} />
            )}
          </svg>
          {up ? 'Signal: Alive' : 'Signal: Undead (offline)'}
        </span>
        <span className="text-base leading-5">{lockedReason ?? (up ? 'Flip it to go offline.' : 'Flip it to restore.')}</span>
      </span>
    </button>
  );
}
