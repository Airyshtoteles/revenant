import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { DevicePeerId, LedgerEntryType } from '@revenant/core';
import { attempt } from './commands';
import { engine } from './engine';
import { playCue } from './sound';

// Entry state of one handset's keypad: the digits keyed so far, the entry type, and the note.
// The keypad and the physical keyboard drive the same functions.

/** Longest amount, in digits: Rp 99.999.999. */
export const MAX_DIGITS = 8;

export interface KeypadState {
  readonly digits: string;
  readonly type: LedgerEntryType;
  readonly note: string;
  /** The plain sentence of a rejected command, or null. */
  readonly error: string | null;
  readonly canCommit: boolean;
  setType(type: LedgerEntryType): void;
  setNote(note: string): void;
  press(text: string): void;
  backspace(): void;
  commit(): Promise<void>;
  /** Keyboard handler for the handset: digits, Backspace, and Enter (when focus is not on a button or field). */
  handleKey(event: KeyboardEvent<HTMLElement>): void;
}

export function useKeypad(peer: DevicePeerId): KeypadState {
  const [digits, setDigits] = useState('');
  const [type, setType] = useState<LedgerEntryType>('sale');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const canCommit = digits !== '' && Number(digits) > 0;

  const press = (text: string): void => {
    playCue('clack');
    setError(null);
    // Leading zeros mean nothing on a cash register: ignore them until a real digit is keyed.
    if (digits === '' && /^0+$/.test(text)) return;
    if (digits.length + text.length > MAX_DIGITS) return;
    setDigits(digits + text);
  };

  const backspace = (): void => {
    playCue('clack');
    setError(null);
    setDigits(digits.slice(0, -1));
  };

  const commit = async (): Promise<void> => {
    if (!canCommit) return;
    playCue('commit');
    const message = await attempt(() => engine.appendLedgerEntry(peer, { amount: Number(digits), type, note: note.trim() }));
    if (message === null) {
      setDigits('');
      setNote('');
      setError(null);
    } else {
      setError(message);
    }
  };

  const handleKey = (event: KeyboardEvent<HTMLElement>): void => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
    const target = event.target;
    // Text fields keep their own keys. The note field commits on Enter through its own handler.
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    if (/^[0-9]$/.test(event.key)) {
      event.preventDefault();
      press(event.key);
    } else if (event.key === 'Backspace') {
      event.preventDefault();
      backspace();
    } else if (event.key === 'Enter' && !(target instanceof HTMLButtonElement)) {
      // A focused button keeps Enter: it activates that button.
      event.preventDefault();
      void commit();
    }
  };

  return { digits, type, note, error, canCommit, setType, setNote, press, backspace, commit, handleKey };
}
