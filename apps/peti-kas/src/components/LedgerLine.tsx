import { useId, useState } from 'react';
import type { DevicePeerId, LedgerEntry } from '@revenant/core';
import { attempt } from '../commands';
import { engine } from '../engine';
import { effectiveNote, formatRupiah, formatTime, signedAmount } from '../format';
import { playCue } from '../sound';
import { GremlinMark } from './FolkloreArt';
import { CaretGlyph, DiamondGlyph, NoteGlyph } from './Glyphs';
import { Key } from './Key';

// One ledger line on the 48 px pitch. The line is a button that opens a tray with two plate keys:
// Note (write an override) and Void or Restore. A voided line stays in the ledger, struck through
// with one rule and marked with a boxed VOID stamp. Expenses show a minus sign and the word
// "Expense" in the same carbon ink as sales.

interface LedgerLineProps {
  peer: DevicePeerId;
  entry: LedgerEntry;
  /** True when a conflict record names this line's note override. */
  conflicted: boolean;
  open: boolean;
  onToggle: () => void;
  /** Called once a Void command succeeds on this line. */
  onVoided?: () => void;
}

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

export function LedgerLine({ peer, entry, conflicted, open, onToggle, onVoided }: LedgerLineProps) {
  const trayId = useId();
  const draftId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const note = effectiveNote(entry);
  const signed = signedAmount(entry);
  const overridden = entry.noteOverride !== undefined;
  const struck = entry.voided ? 'line-through decoration-ink-carbon decoration-2' : '';

  const trimmed = draft.trim();
  const saveBlock = trimmed === '' ? 'Write a note first.' : trimmed === note ? 'Same as the current note.' : null;

  const toggleRow = (): void => {
    playCue('clack');
    setEditing(false);
    setMessage(null);
    onToggle();
  };

  const startEditing = (): void => {
    playCue('clack');
    setDraft(note);
    setMessage(null);
    setEditing(true);
  };

  const save = async (): Promise<void> => {
    if (saveBlock !== null) return;
    playCue('clack');
    const failure = await attempt(() => engine.editLedgerMeta(peer, entry.id, { noteOverride: trimmed }));
    setMessage(failure);
    if (failure === null) setEditing(false);
  };

  const toggleVoid = async (): Promise<void> => {
    const voiding = !entry.voided;
    // Voiding rings the coin the gremlin snatches; restoring is a plain key.
    playCue(voiding ? 'clink' : 'clack');
    const failure = await attempt(() => engine.editLedgerMeta(peer, entry.id, { voided: voiding }));
    setMessage(failure);
    if (failure === null && voiding) onVoided?.();
  };

  return (
    <li className="border-t border-ink-carbon/15">
      <button type="button" aria-expanded={open} aria-controls={trayId} onClick={toggleRow} className="flex h-12 w-full text-left">
        <span className="flex min-w-0 flex-1 flex-col justify-center px-3">
          <span className="flex items-center gap-2 text-base leading-6">
            <span className={`truncate ${struck}`}>{note === '' ? 'No note' : note}</span>
            {entry.voided ? (
              <>
                <span className={`shrink-0 -rotate-3 rounded-xs border-2 border-ink-carbon px-1 leading-4 motion-safe:animate-stamp ${ETCH}`}>
                  Void
                </span>
                <GremlinMark surface="paper" className="h-6" />
              </>
            ) : null}
          </span>
          <span className="flex items-center gap-2 text-xs leading-4 whitespace-nowrap">
            <span className={ETCH}>{entry.type === 'sale' ? 'Sale' : 'Expense'}</span>
            <time dateTime={new Date(entry.createdAt).toISOString()} className="font-mono tabular-nums">
              {formatTime(entry.createdAt)}
            </time>
            {conflicted ? (
              <span className={`inline-flex items-center gap-1 text-ink-conflict-paper ${ETCH}`}>
                <DiamondGlyph className="size-3" />
                Conflict
              </span>
            ) : overridden ? (
              <span className={ETCH}>Edited</span>
            ) : null}
          </span>
        </span>
        <span className="flex w-32 shrink-0 items-center justify-end gap-1 border-l border-ink-carbon/30 pr-2 pl-1">
          <data value={signed} className={`text-base font-medium ${struck}`}>
            {signed > 0 ? '+' : ''}
            {formatRupiah(signed)}
          </data>
          <CaretGlyph open={open} className="size-3" />
        </span>
      </button>

      {open ? (
        <div id={trayId} className="flex flex-col gap-2 border-t border-ink-carbon/15 px-3 py-2">
          <p className="font-mono text-xs leading-4">
            {entry.id} · {entry.deviceId} · clock {entry.logicalClock}
          </p>
          {overridden ? <p className="text-base leading-6">Written as: {entry.note === '' ? 'No note' : entry.note}</p> : null}

          {editing ? (
            <>
              <label htmlFor={draftId} className={ETCH}>
                Note override
              </label>
              <input
                id={draftId}
                type="text"
                value={draft}
                maxLength={60}
                autoComplete="off"
                autoFocus
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void save();
                  } else if (event.key === 'Escape') {
                    setEditing(false);
                  }
                }}
                className="min-h-11 rounded-sm border-2 border-ink-carbon bg-surface-paper px-3 font-sans text-base text-ink-carbon"
              />
              <div className="flex items-center gap-2">
                <Key size="plate" legend="Save" disabled={saveBlock !== null} onClick={() => void save()} />
                <Key size="plate" legend="Cancel" onClick={() => setEditing(false)} />
                {saveBlock === null ? null : (
                  <p className="flex items-center gap-1 text-base leading-5">
                    <NoteGlyph />
                    {saveBlock}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Key size="plate" legend="Note" onClick={startEditing} />
              <Key size="plate" legend={entry.voided ? 'Restore' : 'Void'} onClick={() => void toggleVoid()} />
            </div>
          )}

          {message === null ? null : (
            <p role="alert" className="flex items-center gap-2 text-base leading-6">
              <NoteGlyph />
              {message}
            </p>
          )}
        </div>
      ) : null}
    </li>
  );
}
