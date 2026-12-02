import type { ComponentProps, ReactNode } from 'react';

// A physical key: a face with a 2 px border on a fixed base that shows 4 px below it. On :active the
// face drops 2 px in 60 ms and the base stays put. A latched key (a chosen radio) rests 2 px down.
// Nothing here fills with aluminum: the Alert plate is the only aluminum fill in the app.

/** The surface behind the key: the radio's slate-iron screen or the darker workbench. */
export type Ground = 'slate' | 'bench';

const FACE: Readonly<Record<Ground, string>> = {
  slate: 'bg-surface-slate-iron',
  bench: 'bg-surface-workbench',
};

interface KeyProps extends Omit<ComponentProps<'button'>, 'className' | 'children' | 'type'> {
  legend: ReactNode;
  ground?: Ground;
  latched?: boolean;
  className?: string;
}

export function Key({ legend, ground = 'slate', latched = false, className = '', ...buttonProps }: KeyProps) {
  const rest = latched ? 'translate-y-0.5 underline decoration-2 underline-offset-4' : '';
  return (
    <button type="button" {...buttonProps} className={`group relative flex min-h-12 min-w-11 flex-col pb-1 text-ink-aluminum ${className}`}>
      <span aria-hidden="true" className="absolute inset-x-0 top-1 bottom-0 rounded-sm bg-ink-aluminum/20" />
      <span
        className={`relative flex flex-1 items-center justify-center gap-2 rounded-sm border-2 border-ink-aluminum px-2 font-sans text-xs font-medium tracking-widest uppercase motion-safe:transition-transform motion-safe:duration-[60ms] motion-safe:ease-out group-active:translate-y-0.5 group-disabled:border-dashed ${rest} ${FACE[ground]}`}
      >
        {legend}
      </span>
    </button>
  );
}
