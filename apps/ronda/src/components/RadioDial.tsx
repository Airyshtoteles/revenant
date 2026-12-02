import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Key } from './Key';
import type { Ground } from './Key';

// A segmented dial: a radiogroup of latching keys built from buttons. The chosen key is the only tab
// stop, and the arrow keys move both the choice and the focus, as the radiogroup pattern requires.

interface RadioDialProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ readonly value: T; readonly label: string }>;
  value: T;
  onChange: (next: T) => void;
  ground?: Ground;
  className?: string;
}

export function RadioDial<T extends string>({ label, options, value, onChange, ground = 'slate', className = '' }: RadioDialProps<T>) {
  const radios = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const forward = event.key === 'ArrowRight' || event.key === 'ArrowDown';
    const backward = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    if (!forward && !backward) return;
    event.preventDefault();
    event.stopPropagation();
    const current = options.findIndex((option) => option.value === value);
    const index = (current + (forward ? 1 : -1) + options.length) % options.length;
    const next = options[index];
    if (next === undefined) return;
    onChange(next.value);
    radios.current[index]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((option, index) => (
        <Key
          key={option.value}
          ref={(element) => {
            radios.current[index] = element;
          }}
          role="radio"
          aria-checked={value === option.value}
          tabIndex={value === option.value ? 0 : -1}
          ground={ground}
          latched={value === option.value}
          legend={option.label}
          onClick={() => onChange(option.value)}
        />
      ))}
    </div>
  );
}
