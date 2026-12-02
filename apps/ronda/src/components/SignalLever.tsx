import type { DevicePeerId } from '@revenant/core';
import { PEER_NAME } from '../format';
import { playCue } from '../sound';

// A Signal lever: a switch with an outlined knob that rides up in a slot while the signal is up. It
// severs and restores one handset's signal. Base ink only; the state lives in the lamp beside it.

interface SignalLeverProps {
  peer: DevicePeerId;
  /** True while the signal is up (the handset is not undead). */
  up: boolean;
  /** A reason the lever cannot move now, or null. The reason prints beside the lever. */
  lockedReason: string | null;
  onToggle: (nextUp: boolean) => void;
}

export function SignalLever({ peer, up, lockedReason, onToggle }: SignalLeverProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={up}
      aria-label={`${PEER_NAME[peer]} signal`}
      disabled={lockedReason !== null}
      onClick={() => {
        playCue('thud');
        onToggle(!up);
      }}
      className="group flex min-h-11 min-w-11 items-center gap-3 rounded-sm px-2 text-left text-ink-aluminum"
    >
      <span aria-hidden="true" className="relative block h-9 w-6 shrink-0 rounded-xs border-2 border-current group-disabled:border-dashed">
        <span
          className={`absolute inset-x-0.5 top-0.5 block h-3 rounded-xs border-2 border-current motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out ${
            up ? 'translate-y-0' : 'translate-y-4.5'
          }`}
        />
      </span>
      <span className="flex flex-col">
        <span className="font-sans text-xs font-medium tracking-widest uppercase">Signal</span>
        <span className="text-base leading-5">{lockedReason ?? (up ? 'Up' : 'Severed')}</span>
      </span>
    </button>
  );
}
