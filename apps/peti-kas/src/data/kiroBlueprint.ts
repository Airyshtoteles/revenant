// Curated excerpts of the Kiro files that shaped Revenant, shown by the /.Kiro Blueprint dialog.
// Every excerpt is copied word for word from the file named in `source`, at the lines in `lines`.
// This is a static copy: the app never reads the .kiro folder at run time, so the dialog works offline.

export type BlueprintTabId = 'specs' | 'steering' | 'hooks' | 'properties';

export interface BlueprintExcerpt {
  readonly id: string;
  readonly title: string;
  /** Repository path of the file the excerpt comes from. */
  readonly source: string;
  readonly lines: string;
  readonly body: readonly string[];
}

export interface BlueprintTab {
  readonly id: BlueprintTabId;
  readonly label: string;
  readonly summary: string;
  readonly excerpts: readonly BlueprintExcerpt[];
}

/** Counted from packages/revenant-core/test: Vitest tests, and the tests that call fc.assert. */
export const BLUEPRINT_COUNTS = { coreTests: 60, fastCheckProperties: 23, specProperties: 18 } as const;

export const BLUEPRINT_TABS: readonly BlueprintTab[] = [
  {
    id: 'specs',
    label: 'Specs',
    summary: 'The revenant-foundation spec: requirements, design, and tasks written before any code.',
    excerpts: [
      {
        id: 'requirements',
        title: 'Requirements: what Revenant is',
        source: 'specs/revenant-foundation/requirements.md',
        lines: 'L5 to L10',
        body: [
          'Revenant is an entry for the Kiroween 2026 Hackathon, Skeleton Crew track ("Local-first apps that don\'t die when the signal dies"). Revenant consists of two offline-first apps built on one shared core package:',
          '',
          '- **Peti Kas**: Offline Night-Market Cashbox.',
          '- **Ronda**: Offline Neighborhood Night-Watch Log.',
          '',
          'This specification covers only Phase 0 (repository foundation and Kiro steering) and Phase 1 (monorepo skeleton, UI-facing data contract, and in-memory mock engine). In this phase both apps are minimal placeholders that install, build, type-check, and can host the Phase 2 `/style-tile` route. The mock engine sits behind an interface that a Yjs + IndexedDB engine will implement in Phase 4 without changes to any UI screen.',
        ],
      },
      {
        id: 'decisions',
        title: 'Design decisions: frozen state, injected time, one reconciliation point',
        source: 'specs/revenant-foundation/design.md',
        lines: 'L146 to L148',
        body: [
          '| DD-7 | Entities, arrays, and snapshots are frozen; edits replace entity objects (copy-on-write). | Deep copies on every `getSnapshot()` call | Gives React stable references, protects internal state from consumers, and costs one small allocation per change. |',
          '| DD-8 | The engine takes its Time_Source (`now`) and its ritual wait (`delay`) from its configuration. | Call `Date.now` and `setTimeout` directly | Determinism tests need both. Real timers made property tests slow on Windows. |',
          '| DD-9 | Any Pending_Op makes the engine Partitioned. Live delivery stops until the next Merge Ritual, even after both Peers are alive again. | Resume live delivery after `restoreSignal` | Matches Assumption 4 and keeps the Merge Ritual as the only reconciliation point, so the replicas are identical whenever the engine is In_Sync. |',
        ],
      },
      {
        id: 'merge',
        title: 'Design: the Merge Ritual and its conflict rule, as pseudocode',
        source: 'specs/revenant-foundation/design.md',
        lines: 'L885 to L905',
        body: [
          'completeRitual():',
          '  opsA, opsB := pending[device-a], pending[device-b]',
          '  resolvedAt := now()                                // one Time_Source call per completed ritual',
          '  1. Ledger union: add every append in opsA to replica[device-b] and every append in opsB to',
          '     replica[device-a]. Appends carry the entry as created; later edits travel separately.',
          '  2. Last edits: for each Peer, walk its queue in order and keep, per (entityType, entityId, field),',
          '     the last edit\'s { peer, clock, value }. For checkpoints, also keep the Peer\'s last',
          '     { peer, clock, at } per postId.',
          '  3. Fields, in canonical order (entity type in registry order, entityId by code units,',
          '     field in guard-map order):',
          '       a, b := last edit of device-a, last edit of device-b',
          '       if a and b exist and a.value !== b.value:',
          '         record := resolveConflict({ entityType, entityId, field, edits: [a, b],',
          '                                     id: "conflict-" + (log.length + records.length + 1), resolvedAt })',
          '         value  := record.winningValue; records.push(record)',
          '       else:',
          '         value  := (a ?? b).value                    // one-sided edit, or equal values',
          '       write value into that field in both replicas',
          '  4. Checkpoint metadata: for each checkpoint edited in opsA or opsB, take the',
          '     pickLwwWinner of the two Peers\' last metadata (or the only one) and write its',
          '     peer, clock, and at into deviceId, logicalClock, and updatedAt in both replicas.',
        ],
      },
      {
        id: 'plan',
        title: 'Tasks: the build order',
        source: 'specs/revenant-foundation/tasks.md',
        lines: 'L3 to L7',
        body: [
          '## Overview',
          '',
          'The plan builds the repository in the order the toolchain needs. Git, the license, and the ignore rules come first, then the two always-included steering files. Next come the npm workspace, the core package scaffolding, and both app skeletons, which are installed and building before any core logic exists. The core package then grows one module at a time (data contract, errors and merge policy, conflict resolver, validation, ordering, seed data, mock engine), and `npx tsc --noEmit` keeps passing after every step. The last implementation step wires each app to the engine through its composition module. The plan ends with the required install, the Type_Check of every workspace, a type-error probe, and a report of the created folder structure.',
          '',
          'Core and app code is TypeScript, as the design specifies; the two files in `scripts/` are plain JavaScript ES modules that use Node built-ins only. Commands run in Windows PowerShell 5.1 from the repository root unless a task names a workspace folder.',
        ],
      },
    ],
  },
  {
    id: 'steering',
    label: 'Steering',
    summary: 'Two files Kiro reads in every session: ui-craft.md for the look, architecture.md for the boundaries.',
    excerpts: [
      {
        id: 'ui-craft',
        title: 'ui-craft.md: Tactile Field Instrument',
        source: 'steering/ui-craft.md',
        lines: 'L11 to L19',
        body: [
          'Direction: **Tactile Field Instrument**. Every screen is a physical field tool (ledger book, field radio, workbench), never a generic SaaS dashboard.',
          '',
          '- Draw controls as physical parts: keys, levers, dials, lamps, plates, rules, and stamps. Each control has distinct rest, pressed, and focus states, and a control that cannot act says why next to it.',
          '- Group content into physical modules (paper slip, keypad, radio panel) divided by rules or seams.',
          '- Layout rhythm: a 4 px grid on Tailwind spacing steps 1, 2, 3, 4, 6, 8, and 12 (4 to 48 px). Tappable rows (ledger lines, patrol posts) keep a fixed 48 px pitch; telegraph log lines keep 24 px.',
          '- Phone first: lay out Peti Kas and Ronda for a 360 px wide portrait screen in one column, with primary actions in the bottom half, within thumb reach.',
          '- Motion is mechanical and brief. Transitions take 60 to 300 ms with ease-out and animate `transform` and `opacity` only (put a glow on a pseudo-element and fade its opacity). The only loops are the Resurrecting halo and the Merge Ritual pulses. No bounce, spring overshoot, parallax, or count-up figures.',
          '- Wrap every animation in `motion-safe:` (in script, check `matchMedia(\'(prefers-reduced-motion: reduce)\')`) and give it a static `motion-reduce:` end state.',
          '- Labels are short verbs and nouns ("Record", "Void", "Merge") with no marketing copy and no exclamation marks.',
        ],
      },
      {
        id: 'architecture-packages',
        title: 'architecture.md: one shared core, two thin apps',
        source: 'steering/architecture.md',
        lines: 'L7 to L14',
        body: [
          'Revenant is two offline-first apps, Peti Kas and Ronda, built on one shared core package.',
          '',
          '## Packages',
          '',
          '- Keep a strict separation between `packages/revenant-core` and the two apps, `apps/peti-kas` and `apps/ronda`.',
          '- `packages/revenant-core` (`@revenant/core`) holds the shared local-first contracts, conflict policies, and engines. It is framework-agnostic TypeScript: no React, React DOM, Vite, or Tailwind CSS, and exactly two runtime dependencies, `yjs` and `y-indexeddb` (Phase 4). Its `dependencies` field lists nothing else.',
          '- `apps/peti-kas` (`@revenant/peti-kas`) and `apps/ronda` (`@revenant/ronda`) hold UI only (screens, components, hooks, styles) and stay thin.',
          '- Local-first logic (validation, logical clocks, sync, merge, conflict resolution, ordering, seed data) belongs in core, never in an app.',
        ],
      },
      {
        id: 'architecture-merge',
        title: 'architecture.md: merge policies',
        source: 'steering/architecture.md',
        lines: 'L44 to L50',
        body: [
          '- Every synced entity must declare an explicit merge policy. Register each synced entity type in `SyncedEntityMap` (`src/contracts.ts`), and give its record and every field a policy in `MERGE_POLICY_DECLARATION` (`src/merge-policy.ts`).',
          '- Use only the two canonical policy values, spelled exactly:',
          '  - `append-only`: a field is set once at creation and never changes; records are only added (union by `id`), never removed.',
          '  - `lww-logical-clock-audit`: a field may change after creation. Concurrent edits resolve by last-writer-wins on (logical clock, device id), and equal clocks pick `device-b`. Each conflict on an editable field (concurrent edits with different values) adds one `ConflictResolutionRecord` to the conflict audit log.',
          '- Adding an entity type or a field without a policy fails the Type_Check (`npx tsc --noEmit`). Fix it by declaring the policy, never with a cast.',
          '- Logical clocks, never wall-clock time, decide which edit wins.',
          '- Resolve conflicts only with core\'s `resolveConflict`. Apps never merge data or resolve conflicts.',
        ],
      },
    ],
  },
  {
    id: 'hooks',
    label: 'Hooks',
    summary: 'Two agent hooks that run the property tests and the repository checks without being asked.',
    excerpts: [
      {
        id: 'verify-core-pbt',
        title: 'verify-core-pbt: run npm test when core source is saved',
        source: 'hooks/verify-core-pbt.json',
        lines: 'all 13 lines',
        body: [
          '{',
          '  "version": "v1",',
          '  "hooks": [',
          '    {',
          '      "name": "verify-core-pbt",',
          '      "description": "Runs npm test, which holds the core property tests, when a file under packages/revenant-core/src is saved.",',
          '      "trigger": "PostFileSave",',
          '      "matcher": "packages[\\\\\\\\/]revenant-core[\\\\\\\\/]src[\\\\\\\\/].+\\\\.ts$",',
          '      "action": { "type": "command", "command": "npm test" },',
          '      "timeout": 180',
          '    }',
          '  ]',
          '}',
        ],
      },
      {
        id: 'preflight-compliance',
        title: 'preflight-compliance: run npm run check:repo when the agent stops',
        source: 'hooks/preflight-compliance.json',
        lines: 'all 12 lines',
        body: [
          '{',
          '  "version": "v1",',
          '  "hooks": [',
          '    {',
          '      "name": "preflight-compliance",',
          '      "description": "Runs npm run check:repo when the agent finishes a turn, to guard .kiro/, LICENSE, ink contrast, and import boundaries.",',
          '      "trigger": "Stop",',
          '      "action": { "type": "command", "command": "npm run check:repo" },',
          '      "timeout": 180',
          '    }',
          '  ]',
          '}',
        ],
      },
    ],
  },
  {
    id: 'properties',
    label: 'Property tests',
    summary: '60 core tests; 23 of them are fast-check properties. The design names 18 invariants, and Phase 4 adds three more.',
    excerpts: [
      {
        id: 'invariants',
        title: 'The 18 correctness properties named in design.md',
        source: 'specs/revenant-foundation/design.md',
        lines: 'Correctness Properties, headings',
        body: [
          'Property 1: Canonical order is permutation-independent',
          'Property 2: Conflict records follow last-writer-wins by logical clock',
          'Property 3: Conflict resolution is independent of argument order',
          'Property 4: Mutations stamp clocks and route by connectivity',
          'Property 5: Mutation results carry exactly the requested change',
          'Property 6: Rejected commands change nothing',
          'Property 7: Signal commands are idempotent transitions',
          'Property 8: Replica invariants hold after every step',
          'Property 9: Snapshot references and notifications track state changes exactly',
          'Property 10: Consumers cannot change engine state through snapshots',
          'Property 11: The Merge Ritual has a resurrecting phase that absorbs new work',
          'Property 12: A completed Merge Ritual converges both replicas',
          'Property 13: Conflict records exist exactly for concurrent edits with different values',
          'Property 14: The merge writes exactly the expected values into both replicas',
          'Property 15: The audit log is the ordered history of all merges',
          'Property 16: Reset restores the seed scene',
          'Property 17: Identical inputs give identical snapshots',
          'Property 18: Wall-clock time never influences clocks, ids, or merge outcomes',
        ],
      },
      {
        id: 'convergence',
        title: 'Property 12 in full',
        source: 'specs/revenant-foundation/design.md',
        lines: 'L1313 to L1317',
        body: [
          '### Property 12: A completed Merge Ritual converges both replicas',
          '',
          '*For any* reachable state with both Peers alive, when the Merge Ritual completes, both Peers are `alive`, `mergeRitualInProgress` is false, both Pending_Op counts are 0, both Logical_Clocks equal the greater of the two clocks just before completion, the two replicas hold deep-equal ledger lists and deep-equal checkpoint lists, and every ledger id present in either replica before completion is present exactly once in each replica with its `amount` and `type` unchanged.',
          '',
          '**Validates: Requirements 24.3, 27.6, 28.3, 28.4, 28.5**',
        ],
      },
      {
        id: 'phase-4',
        title: 'Phase 4: three more fast-check properties on the Yjs engine',
        source: 'packages/revenant-core/test/yjs-engine.test.ts',
        lines: '3 properties',
        body: [
          'Same snapshot and same outcome as the Mock engine after every command (100 random command sequences).',
          'One ledger balance on both Peers, and both Y.Docs converge after a Merge Ritual.',
          'One audit record per conflict, and none when the same state merges again.',
        ],
      },
    ],
  },
];
