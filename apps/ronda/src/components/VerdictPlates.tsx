import { useEffect, useState } from 'react';
import type { ConflictResolutionRecord, DevicePeerId, PatrolCheckpoint } from '@revenant/core';
import { PEER_NAME, viewConflict } from '../format';
import { DiamondGlyph } from './Glyphs';
import { Rivets, TopHighlight } from './Faceplate';
import { ProwlerMark } from './FolkloreArt';

// Conflict verdict plates: one enamel plate per resolved conflict, in dark inks. Each plate carries
// the crimson Conflict diamond, both values, both logical clocks, the winning device, and the
// engine's full reason text. The winning value sits in a boxed plate. New plates stamp in
// (scale 1.04 to 1 over 120 ms). Crimson appears here and beside the post a record names, nowhere else.

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

function titleOf(record: ConflictResolutionRecord, posts: readonly PatrolCheckpoint[]): string {
  if (record.entityType === 'patrol-checkpoint') {
    return posts.find((post) => post.id === record.entityId)?.postName ?? record.entityId;
  }
  return record.entityId;
}

function Side({ peer, clock, value, wins }: { peer: DevicePeerId; clock: number; value: string; wins: boolean }) {
  return (
    <div className={`rounded-xs px-2 py-1 ${wins ? 'border-2 border-ink-aluminum' : 'border border-ink-aluminum/30'}`}>
      <dt className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className={`whitespace-nowrap ${ETCH}`}>{PEER_NAME[peer]}</span>
        <span className="font-mono text-xs whitespace-nowrap tabular-nums">{peer}</span>
        <span className="font-mono text-xs whitespace-nowrap tabular-nums">clock {clock}</span>
      </dt>
      <dd className="text-base leading-6 break-words">
        {value === '' ? 'Empty' : value}
        {wins ? <span className={`ml-2 ${ETCH}`}>Wins</span> : null}
      </dd>
    </div>
  );
}

function Plate({ record, posts, fresh }: { record: ConflictResolutionRecord; posts: readonly PatrolCheckpoint[]; fresh: boolean }) {
  const view = viewConflict(record);

  return (
    <li className={`relative rounded-xs border border-ink-aluminum/30 px-4 py-3 ${fresh ? 'motion-safe:animate-stamp' : ''}`}>
      <TopHighlight />
      <Rivets />
      <article className="flex flex-col gap-2">
        <header className="flex items-center gap-2">
          <span className="inline-flex items-center gap-2 text-ink-conflict-dark">
            <DiamondGlyph className="size-6" />
            <span className="font-sans text-base font-medium tracking-widest uppercase">Conflict</span>
          </span>
          <ProwlerMark className="h-8" />
          <span className="ml-auto font-mono text-xs">{record.id}</span>
        </header>
        <p className="text-base leading-6">
          {titleOf(record, posts)}
          <span className="block font-mono text-xs leading-4">
            {record.entityId} · {view.fieldLabel}
          </span>
        </p>
        <dl className="flex flex-col gap-2">
          <Side peer="device-a" clock={record.clockA} value={view.valueA} wins={record.winnerDevice === 'device-a'} />
          <Side peer="device-b" clock={record.clockB} value={view.valueB} wins={record.winnerDevice === 'device-b'} />
        </dl>
        <p className="text-base leading-6">
          <span className={ETCH}>Winner </span>
          <span className="font-mono text-base">{record.winnerDevice}</span>
        </p>
        <p className="text-base leading-6">{record.reason}</p>
      </article>
    </li>
  );
}

interface VerdictPlatesProps {
  records: readonly ConflictResolutionRecord[];
  posts: readonly PatrolCheckpoint[];
  /** Text printed when no conflict is on record. Omit to print nothing. */
  emptyText?: string;
}

export function VerdictPlates({ records, posts, emptyText }: VerdictPlatesProps) {
  // Records already on record when this view opens appear in place. Later ones stamp in.
  const [baseline, setBaseline] = useState<ReadonlySet<string>>(() => new Set(records.map((record) => record.id)));
  useEffect(() => {
    if (records.length === 0) setBaseline(new Set());
  }, [records.length]);

  if (records.length === 0) {
    return emptyText === undefined ? null : <p className="text-base leading-6">{emptyText}</p>;
  }

  return (
    <ol aria-label="Conflict verdict plates" className="flex flex-col gap-4">
      {records.map((record) => (
        <Plate key={record.id} record={record} posts={posts} fresh={!baseline.has(record.id)} />
      ))}
    </ol>
  );
}
