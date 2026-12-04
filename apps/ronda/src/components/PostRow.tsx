import { useId, useState } from 'react';
import type { CheckpointPatch, CheckpointStatus, DevicePeerId, PatrolCheckpoint } from '@revenant/core';
import { attempt } from '../commands';
import { engine } from '../engine';
import { formatTime, STATUS_LABEL } from '../format';
import { playCue } from '../sound';
import { CheckpointMark } from './CheckpointMark';
import { ProwlerMark } from './FolkloreArt';
import { DiamondGlyph, NoteGlyph } from './Glyphs';
import { Key } from './Key';
import { RadioDial } from './RadioDial';

// One post on the patrol board, on the 48 px pitch: the post name over the time and handset of its
// last edit, and the checkpoint mark. Tapping the row opens a tray with the status radiogroup, the
// patrol note, and the Log key. Only the fields that changed are sent, so a note-only edit never
// makes a status edit that could conflict with the other handset.

const STATUS_OPTIONS: ReadonlyArray<{ readonly value: CheckpointStatus; readonly label: string }> = [
  { value: 'unvisited', label: STATUS_LABEL.unvisited },
  { value: 'clear', label: STATUS_LABEL.clear },
  { value: 'alert', label: STATUS_LABEL.alert },
];

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

interface PostRowProps {
  peer: DevicePeerId;
  post: PatrolCheckpoint;
  /** True when a conflict record names this post. */
  conflicted: boolean;
  open: boolean;
  onToggle: () => void;
  /** Called once an Alert is logged on this post. */
  onAlert?: () => void;
}

export function PostRow({ peer, post, conflicted, open, onToggle, onAlert }: PostRowProps) {
  const trayId = useId();
  const noteId = useId();
  const [status, setStatus] = useState<CheckpointStatus>(post.status);
  const [note, setNote] = useState(post.note);
  const [message, setMessage] = useState<string | null>(null);

  const trimmed = note.trim();
  const patch: CheckpointPatch = {
    ...(status === post.status ? {} : { status }),
    ...(trimmed === post.note ? {} : { note: trimmed }),
  };
  const unchanged = patch.status === undefined && patch.note === undefined;

  const toggleRow = (): void => {
    if (!open) {
      setStatus(post.status);
      setNote(post.note);
    }
    setMessage(null);
    onToggle();
  };

  const log = async (): Promise<void> => {
    if (unchanged) return;
    const failure = await attempt(() => engine.updateCheckpoint(peer, post.id, patch));
    setMessage(failure);
    if (failure === null) {
      playCue('relay');
      // An Alert brings out the Night Prowler, with a whisper behind the relay click.
      if (patch.status === 'alert') {
        playCue('whisper');
        onAlert?.();
      }
      onToggle();
    }
  };

  return (
    <li className="border-t border-ink-aluminum/12">
      <button type="button" aria-expanded={open} aria-controls={trayId} onClick={toggleRow} className="flex h-12 w-full items-center gap-2 px-3 text-left">
        <span className="flex min-w-0 flex-1 flex-col justify-center">
          <span className="truncate text-base leading-6">{post.postName}</span>
          <span className="flex items-center gap-2 font-mono text-xs leading-4 whitespace-nowrap tabular-nums">
            <time dateTime={new Date(post.updatedAt).toISOString()}>{formatTime(post.updatedAt)}</time>
            <span>{post.deviceId}</span>
            {conflicted ? (
              <span className={`inline-flex items-center gap-1 text-ink-conflict-dark ${ETCH}`}>
                <DiamondGlyph className="size-3" />
                Conflict
              </span>
            ) : null}
          </span>
        </span>
        {post.status === 'alert' ? <ProwlerMark className="h-8" /> : null}
        <CheckpointMark status={post.status} />
      </button>

      {open ? (
        <div id={trayId} className="flex flex-col gap-2 border-t border-ink-aluminum/12 px-3 py-2">
          <p className="font-mono text-xs leading-4">
            {post.id} · {post.deviceId} · clock {post.logicalClock}
          </p>
          <RadioDial label="Checkpoint status" options={STATUS_OPTIONS} value={status} onChange={setStatus} />
          <label htmlFor={noteId} className={ETCH}>
            Patrol note
          </label>
          <input
            id={noteId}
            type="text"
            value={note}
            maxLength={60}
            autoComplete="off"
            onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void log();
              }
            }}
            className="min-h-11 rounded-sm border-2 border-ink-aluminum bg-surface-slate-iron px-3 font-sans text-base text-ink-aluminum"
          />
          <div className="flex items-center gap-2">
            <Key legend="Log" disabled={unchanged} onClick={() => void log()} />
            {unchanged ? (
              <p className="flex items-center gap-1 text-base leading-5">
                <NoteGlyph />
                Change the status or the note first.
              </p>
            ) : null}
          </div>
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
