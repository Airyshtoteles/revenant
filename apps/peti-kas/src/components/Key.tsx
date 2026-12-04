import type { ComponentProps, ReactNode } from 'react';
import type { Surface } from './SoulMark';

// A physical key: a face with a 2 px border on a fixed base that shows 4 px below it. On :active the
// face drops 2 px in 60 ms and the base stays put. A latched key (a chosen radio) rests 2 px down.

type Tone = 'face' | 'inverted';
type Size = 'pad' | 'padCompact' | 'plate';

const FACE: Readonly<Record<Surface, Readonly<Record<Tone, string>>>> = {
  paper: {
    face: 'border-ink-carbon bg-surface-paper text-ink-carbon',
    inverted: 'border-ink-carbon bg-ink-carbon text-surface-paper ring-1 ring-surface-paper/40 ring-inset',
  },
  dark: {
    face: 'border-ink-aluminum bg-surface-workbench text-ink-aluminum',
    inverted: 'border-ink-aluminum bg-ink-aluminum text-surface-workbench ring-1 ring-surface-workbench/40 ring-inset',
  },
};

const BASE: Readonly<Record<Surface, string>> = {
  paper: 'bg-ink-carbon',
  dark: 'bg-ink-aluminum/30',
};

// pad: calculator legend, 56 px face on a 4 px base. padCompact: the same legend on a 44 px face, used
// inside a Ritual Stage handset so the ledger keeps room above the dock. plate: etched label, 44 px face.
const KEY_HEIGHT: Readonly<Record<Size, string>> = {
  pad: 'min-h-15',
  padCompact: 'min-h-12',
  plate: 'min-h-12',
};

const LEGEND: Readonly<Record<Size, string>> = {
  pad: 'font-mono text-2xl font-medium tabular-nums',
  padCompact: 'font-mono text-2xl font-medium tabular-nums',
  plate: 'px-2 font-sans text-xs font-medium tracking-widest uppercase',
};

interface KeyProps extends Omit<ComponentProps<'button'>, 'className' | 'children' | 'type'> {
  legend: ReactNode;
  surface?: Surface;
  tone?: Tone;
  size?: Size;
  latched?: boolean;
  className?: string;
}

export function Key({
  legend,
  surface = 'paper',
  tone = 'face',
  size = 'pad',
  latched = false,
  className = '',
  ...buttonProps
}: KeyProps) {
  const rest = latched ? 'translate-y-0.5 underline decoration-2 underline-offset-4' : '';
  return (
    <button type="button" {...buttonProps} className={`group relative flex min-w-11 flex-col pb-1 ${KEY_HEIGHT[size]} ${className}`}>
      <span aria-hidden="true" className={`absolute inset-x-0 top-1 bottom-0 rounded-sm ${BASE[surface]}`} />
      <span
        className={`relative flex flex-1 items-center justify-center gap-2 rounded-sm border-2 motion-safe:transition-transform motion-safe:duration-[60ms] motion-safe:ease-out group-active:translate-y-0.5 group-disabled:border-dashed ${rest} ${FACE[surface][tone]} ${LEGEND[size]}`}
      >
        {legend}
      </span>
    </button>
  );
}
