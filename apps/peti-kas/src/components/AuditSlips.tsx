import { useEffect, useState } from 'react';
import type { ConflictResolutionRecord, DevicePeerId, LedgerEntry } from '@revenant/core';
import { effectiveNote, formatRupiah, PEER_NAME, viewConflict } from '../format';
import { GremlinMark } from './FolkloreArt';
import { DiamondGlyph } from './Glyphs';
import type { Surface } from './SoulMark';
import { TearEdge } from './TearEdge';

// Conflict audit slips: one stamped verdict per resolved conflict. Each slip carries the crimson
// Conflict diamond, both values, both logical clocks, the winning device, and the engine's full
// reason text. The winning value sits in a boxed plate. New slips stamp in (scale 1.04 to 1).

const SURFACE: Readonly<Record<Surface, { readonly text: string; readonly seal: string; readonly paper: string }>> = {
  paper: { text: 'text-ink-carbon', seal: 'text-ink-conflict-paper', paper: 'bg-surface-paper' },
  dark: { text: 'text-ink-aluminum', seal: 'text-ink-conflict-dark', paper: 'bg-surface-workbench' },
};

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';

function titleOf(record: ConflictResolutionRecord, entries: readonly LedgerEntry[]): string | null {
  if (record.entityType !== 'ledger-entry') return null;
  const entry = entries.find((candidate) => candidate.id === record.entityId);
  if (entry === undefined) return null;
  const note = effectiveNote(entry);
  return `${note === '' ? 'No note' : note}, ${formatRupiah(entry.amount)}`;
}

function Side({ peer, clock, value, wins, surface }: { peer: DevicePeerId; clock: number; value: string; wins: boolean; surface: Surface }) {
  return (
    <div className={`rounded-xs px-2 py-1 ${wins ? 'border-2 border-current' : 'border border-current/30'}`}>
      <dt className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className={`whitespace-nowrap ${ETCH}`}>{PEER_NAME[peer]}</span>
        <span className="font-mono text-xs whitespace-nowrap tabular-nums">{peer}</span>
        <span className="font-mono text-xs whitespace-nowrap tabular-nums">clock {clock}</span>
      </dt>
      <dd className={`text-base leading-6 break-words ${SURFACE[surface].text}`}>
        {value === '' ? 'Empty' : value}
        {wins ? <span className={`ml-2 ${ETCH}`}>Wins</span> : null}
      </dd>
    </div>
  );
}

function Slip({ record, entries, surface, fresh }: { record: ConflictResolutionRecord; entries: readonly LedgerEntry[]; surface: Surface; fresh: boolean }) {
  const view = viewConflict(record);
  const title = titleOf(record, entries);
  const look = SURFACE[surface];

  return (
    <li className={`${look.paper} ${look.text} ${fresh ? 'motion-safe:animate-stamp' : ''}`}>
      <TearEdge side="top" />
      <article className="flex flex-col gap-2 border-x border-current/30 px-3 py-3">
        <header className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-2 ${look.seal}`}>
            <DiamondGlyph className="size-6" />
            <span className="font-sans text-base font-medium tracking-widest uppercase">Conflict</span>
          </span>
          <GremlinMark surface={surface} className="h-8" />
          <span className="ml-auto font-mono text-xs">{record.id}</span>
        </header>
        <p className="text-base leading-6">
          {title === null ? record.entityId : title}
          <span className="block font-mono text-xs leading-4">
            {record.entityId} · {view.fieldLabel}
          </span>
        </p>
        <dl className="flex flex-col gap-2">
          <Side peer="device-a" clock={record.clockA} value={view.valueA} wins={record.winnerDevice === 'device-a'} surface={surface} />
          <Side peer="device-b" clock={record.clockB} value={view.valueB} wins={record.winnerDevice === 'device-b'} surface={surface} />
        </dl>
        <p className="text-base leading-6">
          <span className={ETCH}>Winner </span>
          <span className="font-mono text-base">{record.winnerDevice}</span>
        </p>
        <p className="text-base leading-6">{record.reason}</p>
      </article>
      <TearEdge side="bottom" />
    </li>
  );
}

interface AuditSlipsProps {
  records: readonly ConflictResolutionRecord[];
  entries: readonly LedgerEntry[];
  surface: Surface;
  /** Text printed when no conflict is on record. Omit to print nothing. */
  emptyText?: string;
}

export function AuditSlips({ records, entries, surface, emptyText }: AuditSlipsProps) {
  // Records already on record when this view opens appear in place. Later ones stamp in.
  const [baseline, setBaseline] = useState<ReadonlySet<string>>(() => new Set(records.map((record) => record.id)));
  useEffect(() => {
    if (records.length === 0) setBaseline(new Set());
  }, [records.length]);

  if (records.length === 0) {
    return emptyText === undefined ? null : <p className={`text-base leading-6 ${SURFACE[surface].text}`}>{emptyText}</p>;
  }

  return (
    <ol aria-label="Conflict audit slips" className="flex flex-col gap-4">
      {records.map((record) => (
        <Slip key={record.id} record={record} entries={entries} surface={surface} fresh={!baseline.has(record.id)} />
      ))}
    </ol>
  );
}
