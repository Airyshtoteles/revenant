import { useId } from 'react';
import type { LedgerEntryType } from '@revenant/core';
import { formatKeyedAmount } from '../format';
import type { KeypadState } from '../useKeypad';
import { BackspaceGlyph, NoteGlyph } from './Glyphs';
import { Key } from './Key';
import { RadioDial } from './RadioDial';

// The entry module: note field, amount readout, Sale/Expense radiogroup, and the beveled keypad.
// Layout: 7 8 9 / 4 5 6 / 1 2 3 / 0 00 000, with Backspace and a tall Commit key in the right column.

const DIGIT_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '00', '000'] as const;

const TYPE_OPTIONS: ReadonlyArray<{ readonly value: LedgerEntryType; readonly label: string }> = [
  { value: 'sale', label: 'Sale' },
  { value: 'expense', label: 'Expense' },
];

/** `compact` shortens every key to 48 px for a Ritual Stage handset; the phone layout keeps the full 60 px keys. */
export function Keypad({ pad, compact = false }: { pad: KeypadState; compact?: boolean }) {
  const noteId = useId();
  const amount = pad.digits === '' ? 0 : Number(pad.digits);
  const size = compact ? 'padCompact' : 'pad';

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={noteId} className="sr-only">
        Note
      </label>
      <input
        id={noteId}
        type="text"
        value={pad.note}
        maxLength={60}
        placeholder="Note"
        autoComplete="off"
        onChange={(event) => pad.setNote(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void pad.commit();
          }
        }}
        className="min-h-11 min-w-0 rounded-sm border-2 border-ink-carbon bg-surface-paper px-3 font-sans text-base text-ink-carbon placeholder:text-ink-undead-paper"
      />

      <div className="flex items-center gap-2">
        <div
          role="group"
          aria-label="Amount keyed"
          className="flex min-h-11 min-w-0 flex-1 items-center justify-end rounded-sm border-2 border-ink-carbon bg-surface-paper px-2"
        >
          <data value={amount} className="truncate text-xl font-medium">
            {formatKeyedAmount(pad.digits)}
          </data>
        </div>
        <RadioDial label="Entry type" options={TYPE_OPTIONS} value={pad.type} onChange={pad.setType} surface="paper" className="shrink-0" />
      </div>

      {pad.error === null ? null : (
        <p role="alert" className="flex items-center gap-2 text-base leading-6">
          <NoteGlyph />
          {pad.error}
        </p>
      )}

      <div className="grid grid-cols-4 grid-rows-4 gap-2">
        {DIGIT_KEYS.map((digit) => (
          <Key key={digit} size={size} legend={digit} aria-label={digit} onClick={() => pad.press(digit)} />
        ))}
        <Key size={size} legend={<BackspaceGlyph />} aria-label="Backspace" onClick={pad.backspace} className="col-start-4 row-start-1" />
        <Key
          size={size}
          tone="inverted"
          disabled={!pad.canCommit}
          aria-label="Commit entry"
          onClick={() => void pad.commit()}
          className="col-start-4 row-span-3 row-start-2"
          legend={
            <span className="flex flex-col items-center gap-2 px-1 text-center font-sans text-xs tracking-widest uppercase">
              Commit
              {pad.canCommit ? null : <span className="font-normal">Key an amount</span>}
            </span>
          }
        />
      </div>
    </div>
  );
}
