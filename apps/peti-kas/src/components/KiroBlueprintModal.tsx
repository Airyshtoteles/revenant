import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { BLUEPRINT_COUNTS, BLUEPRINT_TABS } from '../data/kiroBlueprint';
import type { BlueprintTabId } from '../data/kiroBlueprint';
import { playCue } from '../sound';
import { Key } from './Key';

// The /.Kiro Blueprint: a dialog that shows how Revenant was engineered with Kiro. Four tabs hold
// verbatim excerpts of the specs, the steering files, the hooks, and the property tests (the data lives
// in src/data/kiroBlueprint.ts). It is a modal dialog: focus moves in, Tab stays inside, Escape or the
// Close key or a click outside shuts it, and focus returns to the key that opened it.

const ETCH = 'font-sans text-xs font-medium tracking-widest uppercase';
const FOCUSABLE = 'button:not(:disabled), [tabindex]:not([tabindex="-1"])';

interface KiroBlueprintModalProps {
  open: boolean;
  onClose: () => void;
}

export function KiroBlueprintModal({ open, onClose }: KiroBlueprintModalProps) {
  const baseId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const closeKey = useRef<HTMLDivElement>(null);
  const tabKeys = useRef<Partial<Record<BlueprintTabId, HTMLButtonElement | null>>>({});
  const [active, setActive] = useState<BlueprintTabId>('specs');

  // Focus moves into the dialog on open and returns to the opener on close.
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    closeKey.current?.querySelector('button')?.focus();
    return () => {
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, [open]);

  // Escape closes the dialog wherever focus is.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const tab = BLUEPRINT_TABS.find((candidate) => candidate.id === active) ?? BLUEPRINT_TABS[0];
  if (tab === undefined) return null;
  const tabId = (id: BlueprintTabId): string => `${baseId}-tab-${id}`;
  const panelId = `${baseId}-panel`;

  // Tab and Shift+Tab cycle inside the dialog.
  const trapFocus = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Tab') return;
    const nodes = dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
    const first = nodes?.[0];
    const last = nodes?.[nodes.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  // Arrow keys, Home, and End move between tabs.
  const moveTab = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number): void => {
    const count = BLUEPRINT_TABS.length;
    const target =
      event.key === 'ArrowRight' ? (index + 1) % count : event.key === 'ArrowLeft' ? (index + count - 1) % count : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : null;
    const next = target === null ? undefined : BLUEPRINT_TABS[target];
    if (next === undefined) return;
    event.preventDefault();
    setActive(next.id);
    tabKeys.current[next.id]?.focus();
  };

  return (
    <div
      className="surface-dark fixed inset-0 z-50 flex items-end justify-center bg-surface-workbench/85 p-3 sm:items-center"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${baseId}-title`}
        onKeyDown={trapFocus}
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col rounded-sm border border-ink-aluminum/30 bg-surface-workbench text-ink-aluminum motion-safe:animate-stamp"
      >
        <header className="flex items-start justify-between gap-3 border-b border-ink-aluminum/30 px-4 py-3">
          <div className="min-w-0">
            <p className={ETCH}>/.Kiro Blueprint</p>
            <h2 id={`${baseId}-title`} className="text-2xl leading-8 font-semibold">
              How Revenant was built with Kiro
            </h2>
            <p className="text-base leading-6">
              <data value={BLUEPRINT_COUNTS.coreTests}>{BLUEPRINT_COUNTS.coreTests}</data> core tests,{' '}
              <data value={BLUEPRINT_COUNTS.fastCheckProperties}>{BLUEPRINT_COUNTS.fastCheckProperties}</data> of them fast-check properties.
            </p>
          </div>
          <div ref={closeKey} className="shrink-0">
            <Key
              surface="dark"
              size="plate"
              legend="Close"
              aria-label="Close the Kiro Blueprint"
              onClick={() => {
                playCue('clack');
                onClose();
              }}
            />
          </div>
        </header>

        <div role="tablist" aria-label="Kiro Blueprint sections" className="flex flex-wrap gap-2 border-b border-ink-aluminum/30 px-4 py-2">
          {BLUEPRINT_TABS.map((candidate, index) => {
            const selected = candidate.id === active;
            return (
              <button
                key={candidate.id}
                ref={(node) => {
                  tabKeys.current[candidate.id] = node;
                }}
                type="button"
                role="tab"
                id={tabId(candidate.id)}
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  playCue('clack');
                  setActive(candidate.id);
                }}
                onKeyDown={(event) => moveTab(event, index)}
                className={`min-h-11 rounded-sm px-3 ${ETCH} ${
                  selected ? 'border-2 border-current underline decoration-2 underline-offset-4' : 'border border-ink-aluminum/30'
                }`}
              >
                {candidate.label}
              </button>
            );
          })}
        </div>

        <div id={panelId} role="tabpanel" aria-labelledby={tabId(active)} tabIndex={0} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <p className="text-base leading-6">{tab.summary}</p>
          <ul className="mt-3 flex flex-col gap-4">
            {tab.excerpts.map((excerpt) => (
              <li key={excerpt.id} className="flex flex-col gap-1">
                <h3 className="text-xl leading-7 font-semibold">{excerpt.title}</h3>
                <p className="font-mono text-xs leading-4 break-words">
                  {excerpt.source} · {excerpt.lines}
                </p>
                <pre
                  tabIndex={0}
                  aria-label={`Excerpt: ${excerpt.title}`}
                  className="overflow-x-auto rounded-xs border border-ink-aluminum/30 p-3 font-mono text-xs leading-5 whitespace-pre-wrap"
                >
                  <code>{excerpt.body.join('\n')}</code>
                </pre>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
