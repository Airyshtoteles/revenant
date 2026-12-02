# Design Document: Revenant Foundation (Phase 0 and Phase 1)

## Overview

Revenant is the Kiroween 2026 Skeleton Crew entry: two offline-first apps, Peti Kas (Offline Night-Market Cashbox) and Ronda (Offline Neighborhood Night-Watch Log), built on one shared core package. This design covers Phase 0 (repository foundation and Kiro steering) and Phase 1 (monorepo skeleton, data contract, and in-memory mock engine). When the tasks for this design are complete:

- The workspace root is a git repository with an MIT `LICENSE` and a `.gitignore` that ignores dependencies, build output, secrets, and other AI-tool folders, while `.kiro/` stays tracked.
- `.kiro/steering/ui-craft.md` and `.kiro/steering/architecture.md` load in every Kiro interaction.
- `packages/revenant-core` (`@revenant/core`) exports the data contract, the merge policy declaration, the conflict resolver, and `MockRevenantEngine`. It has zero runtime dependencies and runs in Node.js and in browsers.
- `apps/peti-kas` and `apps/ronda` are Vite + React + TypeScript + Tailwind CSS placeholders with PWA manifests and fixed dev ports. Each app creates its engine in one composition module and sees it only as a `RevenantEngine`.
- `npx tsc --noEmit` passes in every workspace and checks every `.ts` and `.tsx` file, including `vite.config.ts`.

Out of scope for this phase: final screens, `/style-tile` content, Yjs, IndexedDB, the Phase 4 sync engine, service workers, font files, and palette theme tokens.

### Resolved decisions and accepted defaults

The user closed the Open Questions and Assumptions section of `requirements.md`: items 1 to 3 and 12 are resolved decisions, and items 4 to 10 and 13 are accepted assumptions. The user also accepted the scope assumption that font file loading and Tailwind theme tokens arrive with the Phase 2 style tile.

**Resurrecting ink on paper (Open Question 2).** The paper-side Resurrecting ink is `#92400E`, which measures 6.19:1 on the paper surface `#F4EFE6`, as Requirement 6.4 now states. The user chose it over the original value `#B45309`, which measured 4.38:1 and failed the 4.5:1 rule of Requirement 6.7. The dark-side ink `#F59E0B` is unchanged, and every state ink now meets 4.5:1 on its own surfaces with no exception. The UI craft steering stores each state ink once, in its token table, together with the three measured ratios in the same row. Every other steering rule refers to the token name (`ink-resurrecting-paper`), never to the hex value. The foundation checks recompute every ratio from the hex value, so a stale ratio fails the check.

This design uses these values for the closed items:

| Topic | Accepted value |
|---|---|
| Merge policy literal | `lww-logical-clock-audit` in code and in both steering files |
| Resurrecting ink on paper | `#92400E` (6.19:1 on `#F4EFE6`); the dark-side ink stays `#F59E0B` |
| LICENSE copyright holder | Revenant contributors |
| Concurrent edit | Both Peers' edits of the same field are still Pending_Ops at merge time; this also covers the case where only one Peer was severed |
| Equal concurrent values | Applied without a ConflictResolutionRecord |
| Equal logical clocks | The `device-b` edit wins |
| Ledger amounts | Positive whole Rupiah; the sign comes from `type` |
| Package names | `@revenant/core`, `@revenant/peti-kas`, `@revenant/ronda` |
| Engine shape | `subscribe` and `getSnapshot` for React `useSyncExternalStore`; every command method returns a Promise |
| Conflict fields | `entityType` is `'ledger-entry' \| 'patrol-checkpoint'`; conflict-eligible fields are `voided` and `noteOverride` (ledger) and `status` and `note` (checkpoint); amounts never conflict |
| ConflictResolutionRecord shape | A discriminated union keyed on `entityType`: a `'ledger-entry'` record allows `field` `voided` or `noteOverride`, and a `'patrol-checkpoint'` record allows `status` or `note`; every variant carries all 13 fields of Requirement 18.1 (DD-6) |
| PWA | Manifest only, no service worker |

Future consideration only (item 11), not part of this phase: bundling the three Google Fonts as local files so typography renders without a signal.

### Research summary

Package versions were read from the npm registry on 2026-11-22. Content from the linked sources was rephrased for compliance with licensing restrictions.

| Topic | Finding | Effect on the design |
|---|---|---|
| Current stable versions | `vite` 8.3.8, `@vitejs/plugin-react` 6.3.0, `react` and `react-dom` 19.3.1, `@types/react` and `@types/react-dom` 19.3.0, `typescript` 7.0.2, `tailwindcss` and `@tailwindcss/vite` 4.3.5, `vitest` 5.1.1, `fast-check` 4.10.3, `concurrently` 10.0.7, `@types/node` 24.19.2 (matches the Node 24 runtime) | These are the minimum versions in every `package.json`. |
| TypeScript 7 | TypeScript 7.0 (July 2026) is the native Go port. `npm install -D typescript` installs the `tsc` executable that `npx tsc` runs. Release 7.0 ships no compiler API ([Announcing TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)). | No tool in this stack needs the compiler API. TypeScript is pinned with `~7.0.2`, as create-vite does. |
| TypeScript 6 and 7 defaults | `strict` is on, `types` defaults to `[]`, `rootDir` defaults to the tsconfig folder, `noUncheckedSideEffectImports` is on, and `lib: ["DOM"]` includes the iterable DOM APIs ([TypeScript 6.0 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-6-0.html)). | Every tsconfig lists `types` explicitly. Apps use `lib: ["ES2023", "DOM"]`. |
| create-vite react-ts template | Its `tsconfig.json` is a solution file (`"files": []` plus references), and its build runs `tsc -b` ([template tsconfig.json](https://github.com/vitejs/vite/blob/main/packages/create-vite/template-react-ts/tsconfig.json)). | `npx tsc --noEmit` in a folder with that layout checks no files. This design does not copy the template's tsconfig layout (DD-1). |
| Vite and linked packages | Vite treats a linked dependency that does not resolve into `node_modules` as source code and does not pre-bundle it ([Vite: Monorepos and Linked Dependencies](https://vite.dev/guide/dep-pre-bundling)). `server.strictPort` makes Vite exit instead of moving to the next free port ([Vite server options](https://vite.dev/config/server-options)). | Core is consumed as TypeScript source with no build step (DD-2). Dev ports use `strictPort`. |
| Tailwind CSS 4.3 | The official Vite setup is the `@tailwindcss/vite` plugin plus `@import "tailwindcss"` ([Tailwind: Using Vite](https://tailwindcss.com/docs/installation/using-vite)). Class detection scans files under the working directory except `.gitignore`d files, `node_modules`, binaries, and CSS; `source()` sets the base path ([Detecting classes in source files](https://tailwindcss.com/docs/detecting-classes-in-source-files)). | Each app stylesheet uses `@import "tailwindcss" source("..")`, so detection does not depend on the folder the build runs from (DD-5). |
| npm exec in workspaces | Under the default hoisted layout, `npm exec` walks up from the workspace folder to the root `node_modules/.bin` ([npm/cli#9639](https://github.com/npm/cli/pull/9639)). | TypeScript is installed once at the root, and `npx tsc --noEmit` still works inside each workspace folder (DD-3). |
| concurrently 10 | Commands run in `cmd.exe` on Windows and `/bin/sh` elsewhere; `npm:<script>` expands to `npm run <script>`; `--kill-others` stops the remaining commands when one exits ([concurrently docs](https://github.com/open-cli-tools/concurrently/tree/main/docs)). Version 10.0.7 depends on `tree-kill` for process-tree termination. | The root `dev` script uses `concurrently --kill-others` (DD-4). |
| React external stores | `getSnapshot` must return the same immutable value while the store is unchanged, and passing a new `subscribe` function on each render makes React resubscribe ([useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore)). | The engine caches frozen snapshots. Apps pass module-level wrapper functions to the hook. |
| fast-check | Model-based testing builds command sequences with `fc.commands` and runs them with `fc.modelRun`, `fc.asyncModelRun`, or `fc.scheduledModelRun` ([fast-check model-based testing](https://fast-check.dev/docs/advanced/model-based-testing/)). | Engine properties run generated command sequences against the mock engine. |
| Kiro steering | The YAML front matter `inclusion: always` must open the file ([Kiro steering](https://kiro.dev/docs/steering/)). | Both steering files start with that front matter. |
| PWA install criteria | Chrome needs `name` or `short_name`, a 192 px and a 512 px icon, `start_url`, and a `display` such as `standalone` ([web.dev install criteria](https://web.dev/install-criteria)). | Each manifest lists 192×192 and 512×512 PNG icons. |
| WCAG 2.2 | Text needs 4.5:1, large text 3:1, and computed ratios are compared without rounding ([SC 1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)). A 44×44 CSS px target meets SC 2.5.5 ([SC 2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)). | Pass and fail use unrounded ratios; tables show two decimals. |

### Toolchain spike

To confirm these findings on the target machine (Windows, Windows PowerShell 5.1, Node 24.11.1, npm 11.2.0), I built a throwaway copy of this layout in `%TEMP%` with the versions above and deleted it afterwards. Results:

1. `npm install` exited 0, wrote one root `package-lock.json`, and linked `node_modules/@revenant/core` to `packages/revenant-core` (a junction on Windows).
2. `npx tsc --noEmit`, typed in PowerShell inside each workspace folder, used the root TypeScript without an install prompt and exited 0. `--listFilesOnly` showed that the app program contains the app's `src` files, `vite.config.ts`, and core's `src` files, and that the core program contains `src`, `test`, and `vitest.config.ts`.
3. A type error in `vite.config.ts` made the app check exit 1. Adding a field to `LedgerEntry`, or a new entity type to the entity registry, without a merge policy produced error TS2741 in `merge-policy.ts`.
4. With a type error in one app, the root `npm run typecheck` still ran all three workspaces and exited 1.
5. `npm run build` built both apps with Vite 8.3.8. The CSS contained every utility used in the source, including arbitrary color classes, both when building from the app folder and from the repo root with `source("..")`.
6. `npm run dev` served Peti Kas on 5173 and Ronda on 5174. `/style-tile` returned 200 `text/html` with the root element, and `/manifest.webmanifest` returned `application/manifest+json`.
7. Sending CTRL_C_EVENT to the dev console stopped both servers; both ports were free and no Node processes remained. Killing one server made concurrently stop the other.
8. Vitest 5.1.1 with fast-check 4.10.3 ran in Node, where `window` and `document` are absent. Under core's tsconfig, `globalThis.window` is a type error (TS7017).
9. `git check-ignore` confirmed the planned `.gitignore`: all 8 listed paths ignored, all 3 Kiro paths tracked.
10. A 40-line PNG writer using only `node:zlib` and `node:fs` produced 192×192 and 512×512 icons that the Windows image decoder opened.
11. Under TypeScript 7, the correlated `ConflictResolutionRecord` union rejected mismatched entity type, field, and value combinations, and the patch types rejected non-editable fields.
12. In a second throwaway check, the `contracts.ts` and `merge-policy.ts` listings of this design, a reference `resolveConflict` implementation, and the type-level tests described under Testing Strategy (including both Requirement 20.5 cases) compiled with TypeScript 7.0.2 and `tsconfig.base.json`, with every `@ts-expect-error` line consumed.

One measurement shaped the test design: awaiting a real `setTimeout(0)` cost about 15 ms per Merge Ritual on Windows, so property tests inject the ritual wait instead of using real timers.

## Architecture

### Repository layout

```text
Revenant/
├── .git/                               created by git init
├── .gitignore
├── LICENSE
├── package.json                        root workspace (private), root scripts
├── package-lock.json                   the only lockfile
├── tsconfig.base.json                  shared compiler options, no files
├── scripts/
│   ├── foundation-checks.test.mjs      repository rule checks (node:test, Node built-ins only)
│   └── generate-placeholder-icons.mjs  writes the four placeholder PNG icons
├── .kiro/
│   ├── steering/
│   │   ├── ui-craft.md
│   │   └── architecture.md
│   └── specs/revenant-foundation/      requirements.md, design.md, tasks.md, .config.kiro
├── packages/
│   └── revenant-core/                  @revenant/core
│       ├── package.json                exports "./src/index.ts"
│       ├── tsconfig.json
│       ├── vitest.config.ts
│       ├── src/
│       │   ├── index.ts                package entry point
│       │   ├── contracts.ts            Data_Contract (types only)
│       │   ├── merge-policy.ts         Merge_Policy_Declaration
│       │   ├── conflict-resolver.ts    Conflict_Resolver (pure functions)
│       │   ├── validation.ts           input and patch validation
│       │   ├── errors.ts               RevenantEngineError
│       │   ├── ordering.ts             canonical snapshot order
│       │   ├── seed-data.ts            Seed_Data
│       │   └── mock-engine.ts          MockRevenantEngine
│       └── test/
│           ├── support/                harness, arbitraries, scenarios, oracle
│           ├── contracts.types.ts      type-level tests (checked by tsc, not run by Vitest)
│           └── *.test.ts               example and property tests
└── apps/
    ├── peti-kas/                       @revenant/peti-kas
    │   ├── package.json
    │   ├── tsconfig.json
    │   ├── vite.config.ts              port 5173, strictPort
    │   ├── index.html
    │   ├── public/
    │   │   ├── manifest.webmanifest
    │   │   └── icons/                  icon-192.png, icon-512.png
    │   └── src/
    │       ├── main.tsx
    │       ├── App.tsx                 placeholder
    │       ├── index.css
    │       ├── engine.ts               Engine_Composition_Module
    │       └── useEngineSnapshot.ts
    └── ronda/                          @revenant/ronda, same shape, port 5174
```

### Key design decisions

| ID | Decision | Alternatives considered | Rationale |
|---|---|---|---|
| DD-1 | Each workspace has one non-solution `tsconfig.json` that includes all of its TypeScript files (apps: `src` and `vite.config.ts`; core: `src`, `test`, and `vitest.config.ts`). Shared options live in `tsconfig.base.json`. | create-vite's solution tsconfig with `tsconfig.app.json` and `tsconfig.node.json`; project references with `tsc -b` | Requirement 32 defines the check as `npx tsc --noEmit` in the workspace folder, and a solution tsconfig makes that command check nothing. The cost of one program per app is that Node types are visible to browser source during type checking; the import-boundary check and the architecture steering cover that gap. |
| DD-2 | Core is consumed as TypeScript source through `"exports": { ".": "./src/index.ts" }`, with no build step. | Build core to `dist` with declaration files | Vite transforms linked packages as source and TypeScript resolves the workspace link to its real path, so there is no build output to keep in sync and hot reload works across packages. Core must compile under both the core options and the app options; the shared base config keeps them aligned. |
| DD-3 | `typescript`, `@types/node`, and `concurrently` are root devDependencies. Each workspace declares the tools it imports (`vite`, `vitest`, and so on). | Declare TypeScript in every workspace | One TypeScript version for the whole repository. npm hoists the binary to the root `node_modules/.bin`, where workspace scripts and `npx` find it. |
| DD-4 | The root `dev` script runs `concurrently --kill-others` over two `npm:` scripts. Each Vite config fixes its port with `strictPort: true`: Peti Kas 5173, Ronda 5174. | `npm-run-all2`; a custom Node launcher; `npm run dev --workspaces` (runs workspaces one after another, so the second server never starts) | concurrently handles cmd.exe quoting, prefixes output by app, and kills the other process tree when one server dies, so a failed start never leaves one server running. The spike confirmed that Ctrl+C frees both ports on Windows. |
| DD-5 | Tailwind CSS 4 through `@tailwindcss/vite`, with `@import "tailwindcss" source("..")` in each app stylesheet. | PostCSS plugin; Tailwind CLI | The Vite plugin is the documented path for Vite. The explicit base path makes class detection independent of the working directory. |
| DD-6 | `ConflictResolutionRecord` is a discriminated union keyed on `entityType`, with one member per (entity type, editable field) pair, built from the exported generic interface `ConflictRecordOf<E, F>`. | A single `interface` | Requirements 18.1 and 18.3 require a discriminated union keyed on `entityType` whose allowed `field` values depend on `entityType`, which an interface cannot express. The union carries every field listed in Requirement 18.1, and narrowing on `entityType` and `field` gives the exact value type. |
| DD-7 | Entities, arrays, and snapshots are frozen; edits replace entity objects (copy-on-write). | Deep copies on every `getSnapshot()` call | Gives React stable references, protects internal state from consumers, and costs one small allocation per change. |
| DD-8 | The engine takes its Time_Source (`now`) and its ritual wait (`delay`) from its configuration. | Call `Date.now` and `setTimeout` directly | Determinism tests need both. Real timers made property tests slow on Windows. |
| DD-9 | Any Pending_Op makes the engine Partitioned. Live delivery stops until the next Merge Ritual, even after both Peers are alive again. | Resume live delivery after `restoreSignal` | Matches Assumption 4 and keeps the Merge Ritual as the only reconciliation point, so the replicas are identical whenever the engine is In_Sync. |
| DD-10 | Canonical snapshot order: ledger entries by `createdAt`, then `logicalClock`, then `deviceId`, then `id`; checkpoints by `id`. Strings compare by UTF-16 code units, not by locale. | Insertion order; Lamport order | Requirement 22.6 needs an order derived from field values. Time order reads like a paper ledger, and the extra keys make the order total. |
| DD-11 | `scripts/foundation-checks.test.mjs` checks repository rules with the Node test runner and Node built-ins only. | Manual checklists; a fourth workspace | Turns about 40 file and configuration criteria into a repeatable check that later phases keep running. It is plain JavaScript because the root is not a Workspace and is outside every Type_Check. |
| DD-12 | `scripts/generate-placeholder-icons.mjs` writes the four PNG icons with `node:zlib`; the PNG files are committed. | Hand-drawn image files; an image library | The generator needs no dependency and was verified in the spike. The icons are placeholders for Phase 2 to replace. |
| DD-13 | Each placeholder renders one count read from the engine snapshot. | A static placeholder | Makes `vite build` bundle the composition module and `@revenant/core`, so Phase 1 exercises the workspace link and the engine wiring end to end. |

### Dependency rules

```mermaid
flowchart LR
    subgraph APPS["apps"]
        PK["@revenant/peti-kas"]
        RO["@revenant/ronda"]
    end
    subgraph CORE["packages/revenant-core (@revenant/core)"]
        IDX["src/index.ts"]
        CON["contracts.ts (types only)"]
        MP["merge-policy.ts"]
        CR["conflict-resolver.ts"]
        VAL["validation.ts"]
        ERR["errors.ts"]
        ORD["ordering.ts"]
        SEED["seed-data.ts"]
        ME["mock-engine.ts"]
    end
    PK -->|"@revenant/core"| IDX
    RO -->|"@revenant/core"| IDX
    IDX --> CON
    IDX --> MP
    IDX --> CR
    IDX --> ERR
    IDX --> ME
    ME --> CR
    ME --> VAL
    ME --> ORD
    ME --> SEED
    CR --> MP
    CR --> ERR
    VAL --> ERR
```

Every core module may import types from `contracts.ts`; those edges are omitted from the diagram. The allowed and forbidden imports are:

| Importing code | May import | Must not import |
|---|---|---|
| `packages/revenant-core/src/**` | its own files; ECMAScript built-ins | any app; React, React DOM, Vite, Tailwind CSS; DOM-only or Node-only APIs |
| `packages/revenant-core/test/**`, `vitest.config.ts` | core `src`; `vitest`, `vitest/config`, `fast-check` | any app |
| `apps/<app>/src/**` | its own files; `@revenant/core` (package entry only); `react`, `react/*`, `react-dom/*` | the other app; core files by relative path or package subpath; `node:*` modules |
| `apps/<app>/vite.config.ts` | `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite` | app source files |

Core's `exports` map exposes only the package entry, so a subpath import such as `@revenant/core/src/mock-engine` fails to resolve in TypeScript and in Vite.

### Scripts and toolchain

```mermaid
flowchart TD
    DEV["npm run dev"] --> CONC["concurrently --kill-others"]
    CONC --> DPK["npm run dev:peti-kas"]
    CONC --> DRO["npm run dev:ronda"]
    DPK --> VPK["vite in apps/peti-kas, port 5173"]
    DRO --> VRO["vite in apps/ronda, port 5174"]
    TC["npm run typecheck"] --> T1["tsc --noEmit in packages/revenant-core"]
    TC --> T2["tsc --noEmit in apps/peti-kas"]
    TC --> T3["tsc --noEmit in apps/ronda"]
    BLD["npm run build"] --> B1["tsc --noEmit, then vite build, in each app"]
    TST["npm test"] --> V1["vitest run in packages/revenant-core"]
    CHK["npm run check:repo"] --> N1["node --test scripts/foundation-checks.test.mjs"]
    VER["npm run verify"] --> TC
    VER --> TST
    VER --> BLD
    VER --> CHK
```

npm runs every script body in `cmd.exe` on Windows (the `script-shell` setting is unset on the target machine) and in `/bin/sh` elsewhere. Script bodies therefore use only syntax both shells accept: double quotes, `&&`, and no inline environment variable assignments. The developer types the same command, for example `npm run dev`, in Windows PowerShell 5.1 or in a POSIX shell (Requirement 10.5).

### Type-check strategy

Each workspace has exactly one TypeScript program, defined by its `tsconfig.json`:

| Workspace | `include` | `lib` | `types` | Also checked through imports |
|---|---|---|---|---|
| `packages/revenant-core` | `src`, `test`, `vitest.config.ts` | `ES2023` | `node` | none |
| `apps/peti-kas`, `apps/ronda` | `src`, `vite.config.ts` | `ES2023`, `DOM` | `vite/client`, `node` | core `src` files, through `@revenant/core` |

- Core excludes the DOM library, so a DOM global in core is a type error. Node types are present because the tests and `vitest.config.ts` run in Node and because Vite's and Vitest's declarations reference them.
- Apps include Node types because `vite.config.ts` runs in Node and because Vite's declarations reference them. Browser source can therefore see Node globals during type checking. The import-boundary check rejects `node:*` imports in app source, and the architecture steering forbids Node-only APIs in app source.
- Core source is checked twice: by core's own program and by each app's program, under the app's options. Both extend `tsconfig.base.json`, so the strictness options match.
- The root `typecheck` script runs `npm run typecheck --workspaces`, which runs `tsc --noEmit` in each workspace, continues after a failure, and exits non-zero when any workspace fails (verified in the spike).
- The foundation checks compare each program's `--listFilesOnly` output with the `.ts` and `.tsx` files on disk, so a file left out of a program fails the check (Requirement 32.2).

### How the apps consume core without a build step

1. npm links `node_modules/@revenant/core` to `packages/revenant-core` because each app declares `"@revenant/core": "*"`, which the local workspace satisfies.
2. Core's `package.json` maps the package entry to `./src/index.ts`.
3. TypeScript (`moduleResolution: "bundler"`) follows the `exports` map, resolves the link to its real path, and checks core's source inside the app program.
4. Vite resolves the same real path. The path is outside `node_modules`, so Vite treats core as source code, transforms its TypeScript, and applies hot reload to it.
5. Consequently, core source must use erasable TypeScript syntax only (`erasableSyntaxOnly`), no path aliases, and nothing that depends on emitted output.

### Engine runtime model

The engine is always in one of three modes. Each Peer's Connection_Soul_State is derived from the mode and the Peer's signal.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> InSync: construct or resetSampleData()
    InSync --> InSync: accepted mutation, delivered to both replicas
    InSync --> Partitioned: severSignal(peer)
    InSync --> Ritual: triggerMergeRitual()
    Partitioned --> Partitioned: accepted mutation, queued as a Pending_Op
    Partitioned --> InSync: restoreSignal(peer) leaves both alive with nothing pending
    Partitioned --> InSync: resetSampleData()
    Partitioned --> Ritual: triggerMergeRitual() with both Peers alive
    Ritual --> Ritual: accepted mutation, queued for this ritual
    Ritual --> InSync: Merge_Ritual_Duration elapses and the merge completes
```

| Mode | Condition | Soul state of each Peer | Effect of an accepted Mutation |
|---|---|---|---|
| In_Sync | no ritual, both signals on, both queues empty | `alive` | applied to both replicas immediately |
| Partitioned | no ritual, and a signal is off or a queue is non-empty | `alive` or `undead`, from the Peer's own signal | applied to the acting replica and queued as one Pending_Op |
| Ritual | a Merge Ritual is in progress | `resurrecting` for both | applied to the acting replica and queued; the same ritual delivers it |

The sequence below shows the tie-break case. Both Peers start at logical clock 15, the highest clock in the Seed_Data.

```mermaid
sequenceDiagram
    autonumber
    participant UI as App screen
    participant E as MockRevenantEngine
    UI->>E: severSignal("device-a")
    E-->>UI: notify, device-a undead
    UI->>E: editLedgerMeta("device-a", "seed-ledger-03", voided true)
    Note over E: device-a clock becomes 16, op queued on device-a
    UI->>E: editLedgerMeta("device-b", "seed-ledger-03", voided false)
    Note over E: engine is Partitioned, device-b clock becomes 16, op queued on device-b
    UI->>E: restoreSignal("device-a")
    E-->>UI: notify, both alive, one Pending_Op each
    UI->>E: triggerMergeRitual()
    E-->>UI: notify, both resurrecting
    Note over E: waits Merge_Ritual_Duration
    E->>E: deliver both queues, resolve voided at clocks 16 and 16, tie-break picks device-b
    E-->>UI: notify, both alive, replicas identical, audit record conflict-1
    E-->>UI: resolve summary, 1 op from each Peer, 1 conflict
```

### Engine replacement path

```mermaid
flowchart LR
    UI["App screens and useEngineSnapshot"] -->|"RevenantEngine only"| COMP["src/engine.ts (Engine_Composition_Module)"]
    COMP -->|"Phase 1"| MOCK["new MockRevenantEngine()"]
    COMP -.->|"Phase 4"| YJS["Yjs and IndexedDB engine"]
    MOCK --> RULES["MERGE_POLICY_DECLARATION and resolveConflict"]
    YJS -.-> RULES
```

In Phase 4, only the expression in each app's `src/engine.ts` changes. Screens, hooks, and the contract stay as they are. The Phase 4 engine lives in `packages/revenant-core`, satisfies `RevenantEngine`, and reuses the merge policy declaration, the conflict resolver, the seed data, the ordering rules, and `RevenantEngineError`.

## Components and Interfaces

### C1. Git repository, LICENSE, and .gitignore

**Git initialization (Requirement 1).** The Foundation_Setup runs `git -C <workspace root> rev-parse --show-toplevel` and acts on the result:

| Result | Action |
|---|---|
| Fails with "not a git repository" (the state observed on 2026-11-22) | Run `git init` in the workspace root. |
| Prints the workspace root | Keep the repository as it is: no `git init`, no `git config` writes, no commits. |
| Prints a parent folder | Stop and ask the user, because initializing a nested repository changes how the parent repository sees this folder. |

The Foundation_Setup creates no commits and does not rename branches; the initial branch name follows the user's own git configuration.

**LICENSE (Requirement 2).** The file is the SPDX `MIT` license text ([spdx.org/licenses/MIT](https://spdx.org/licenses/MIT.html)) verbatim, with the title line `MIT License` and the copyright line `Copyright (c) 2026 Revenant contributors`. It includes the permission notice and the warranty disclaimer.

**.gitignore (Requirement 3).** Exact content, verified with `git check-ignore` in the spike:

```gitignore
# Dependencies
node_modules

# Build output and Vite caches
dist
.vite

# Local environment files and secrets
.env*

# OS metadata
.DS_Store

# Other AI tool folders (Kiro files under .kiro/ stay tracked)
.antigravity/
.gemini/
.claude/
```

No pattern matches `.kiro`. The `.env*` pattern also ignores a future `.env.example`; adding such a file later needs a `!.env.example` exception.

### C2. UI craft steering (`.kiro/steering/ui-craft.md`)

The file opens with this front matter, on its first three lines:

```yaml
---
inclusion: always
---
```

Sections and required content:

| Section | Content | Requirements |
|---|---|---|
| Direction | Names the direction "Tactile Field Instrument": every screen is a physical field tool (ledger book, field radio, workbench), never a generic SaaS dashboard. | 4.3 |
| Prohibited | SaaS dashboard cards; generic gray boxes styled with `rounded-xl`; purple-green Halloween clichés; native OS emojis (use drawn SVG glyphs instead); native `<select>` dropdowns (use custom controls such as segmented dials or keypad pickers built from buttons with ARIA roles). | 4.4 |
| Peti Kas surface | Warm aged thermal paper and a ruled ledger book; paper `#F4EFE6`, carbon ink `#1C1917`; hairline ledger grids; `tabular-nums` monospace figures; a heavy beveled calculator keypad. | 5.1 |
| Ronda surface | Matte dark enamel field radio and patrol board; slate-iron `#121417`; etched aluminum labels; warm filament lantern indicators; a telegraph patrol log. | 5.2 |
| Ritual Stage surface | Dark charcoal workbench `#0F1114` framing two clearly labeled simulated handsets ("Handset A, device-a" and "Handset B, device-b") side by side, joined by a brass and copper central conduit for the Merge Ritual. Not built in this phase. | 5.3 |
| State inks | The token table below; the Undead state looks calm and normal, uses a subtle grain texture (a low-opacity, static noise layer), and is never shown in red; Conflict styling appears only for audit divergence, never for offline or syncing states. | 6.1 to 6.6, 6.8 |
| Contrast rule | Every state ink reaches at least 4.5:1 against each surface it is used on, judged on the unrounded ratio; paper inks are used only on the paper surface and dark inks only on the dark surfaces. | 6.7 |
| Typography | Only the free Google Fonts `IBM Plex Mono`, `Newsreader`, and `Space Grotesk`. Suggested roles: Space Grotesk for labels and body text, Newsreader for headings, IBM Plex Mono for amounts, clocks, and identifiers. Numeric figures set in IBM Plex Mono use `tabular-nums`. | 7.1, 7.2 |
| Touch targets | Every interactive element has a touch target of at least 44×44 CSS pixels (WCAG 2.2 SC 2.5.5). | 7.3 |
| Tailwind usage | Use complete, static class names; never build class names from string fragments, because Tailwind detects classes as plain text. | supports 12.4 |

**State ink token table.** This table is the only place where a state ink's hex value appears in the steering. Values in parentheses are measured but not permitted, because they fall below the threshold or the ink belongs to another surface group.

| Token | State | Surface group | Hex | vs `#F4EFE6` | vs `#121417` | vs `#0F1114` | Status |
|---|---|---|---|---|---|---|---|
| `ink-alive-paper` | Alive (online) | Paper | `#1F6A43` | 5.73 | (2.81) | (2.88) | Pass |
| `ink-alive-dark` | Alive (online) | Dark | `#52C48A` | (1.91) | 8.45 | 8.66 | Pass |
| `ink-undead-paper` | Undead (offline) | Paper | `#3E4C59` | 7.69 | (2.09) | (2.15) | Pass |
| `ink-undead-dark` | Undead (offline) | Dark | `#94A3B8` | (2.24) | 7.20 | 7.37 | Pass |
| `ink-resurrecting-paper` | Resurrecting (syncing, Merge Ritual) | Paper | `#92400E` | 6.19 | (2.60) | (2.67) | Pass |
| `ink-resurrecting-dark` | Resurrecting (syncing, Merge Ritual) | Dark | `#F59E0B` | (1.88) | 8.59 | 8.80 | Pass |
| `ink-conflict-paper` | Conflict (audit divergence) | Paper | `#9F1239` | 7.00 | (2.30) | (2.36) | Pass |
| `ink-conflict-dark` | Conflict (audit divergence) | Dark | `#FB7185` | (2.35) | 6.86 | 7.03 | Pass |

The steering also lists the two base inks used for plain text, in a separate table with the same columns: `ink-carbon` `#1C1917` (15.27 on paper; 1.06 and 1.08 on the dark surfaces, not permitted) and `ink-aluminum` `#D7DCE2` (13.38 on `#121417`, 13.71 on `#0F1114`; 1.20 on paper, not permitted).

All ratios use the WCAG 2.x relative luminance formula and are shown rounded to two decimals; pass or fail is judged on the unrounded ratio. Every row reaches at least 4.5:1 on each surface of its own group, so every Status cell reads `Pass` and no row needs an exception to Requirement 6.7.

### C3. Architecture steering (`.kiro/steering/architecture.md`)

The file opens with the same `inclusion: always` front matter. Sections:

| Section | Content | Requirements |
|---|---|---|
| Packages | `packages/revenant-core` holds shared local-first contracts, conflict policies, and engines. `apps/peti-kas` and `apps/ronda` hold UI only and stay thin. | 8.3 |
| Import direction | Apps import from `@revenant/core` (package entry only). Core imports from no app. Neither app imports from the other. The import table from the Architecture section of this design. | 8.4 |
| Engine boundary | Apps see the engine only as `RevenantEngine`. `src/engine.ts` is each app's only Engine_Composition_Module and the only file that names a concrete engine. UI reads state only through `subscribe` and `getSnapshot` and never assumes a command's change is visible before its Promise settles. | supports 31.3, 31.4 |
| Merge policies | Every synced entity is registered in `SyncedEntityMap` and declares an explicit merge policy in `MERGE_POLICY_DECLARATION`, using the canonical values `append-only` and `lww-logical-clock-audit`. Adding an entity type or a field without a policy fails the Type_Check. | 8.5 |
| Runtime constraints | No paid or external AI APIs in the runtime of any workspace. Core uses ECMAScript built-ins plus `setTimeout` and `queueMicrotask` only, so it runs in Node.js and browsers. No Yjs or IndexedDB packages until Phase 4. | 8.6, 11.6, 31.6 |
| Tooling rules | One non-solution `tsconfig.json` per workspace that includes every TypeScript file; `npx tsc --noEmit` is the Type_Check; root scripts must run in `cmd.exe` and `/bin/sh`. | 32.2, 10.5 |

### C4. Root workspace

`package.json`:

```json
{
  "name": "revenant",
  "private": true,
  "type": "module",
  "workspaces": ["packages/*", "apps/*"],
  "engines": { "node": "^22.12.0 || ^24.0.0 || >=26.0.0" },
  "scripts": {
    "dev": "concurrently --kill-others --names peti-kas,ronda \"npm:dev:peti-kas\" \"npm:dev:ronda\"",
    "dev:peti-kas": "npm run dev --workspace @revenant/peti-kas",
    "dev:ronda": "npm run dev --workspace @revenant/ronda",
    "typecheck": "npm run typecheck --workspaces",
    "build": "npm run build --workspaces --if-present",
    "test": "npm run test --workspaces --if-present",
    "check:repo": "node --test scripts/foundation-checks.test.mjs",
    "verify": "npm run typecheck && npm test && npm run build && npm run check:repo"
  },
  "devDependencies": {
    "@types/node": "^24.19.2",
    "concurrently": "^10.0.7",
    "typescript": "~7.0.2"
  }
}
```

- `typecheck` has no `--if-present`, so a workspace without a `typecheck` script fails the run.
- `build` uses `--if-present` because core has no build script (Requirement 10.7).
- The `engines` range is the intersection of the Vitest 5, Vite 8, and concurrently 10 requirements.

`tsconfig.base.json` (compiler options only, no `include`):

```json
{
  "compilerOptions": {
    "target": "es2023",
    "module": "esnext",
    "moduleResolution": "bundler",
    "moduleDetection": "force",
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "isolatedModules": true,
    "noEmit": true,
    "skipLibCheck": true,
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noImplicitOverride": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noFallthroughCasesInSwitch": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

### C5. Core package manifest and configuration

`packages/revenant-core/package.json`:

```json
{
  "name": "@revenant/core",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "sideEffects": false,
  "exports": { ".": "./src/index.ts" },
  "scripts": {
    "typecheck": "tsc --noEmit",
    "test": "vitest run"
  },
  "devDependencies": {
    "fast-check": "^4.10.3",
    "vitest": "^5.1.1"
  }
}
```

The manifest has no `dependencies` field: core has zero runtime dependencies (Requirement 11.4).

`packages/revenant-core/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2023"],
    "types": ["node"]
  },
  "include": ["src", "test", "vitest.config.ts"]
}
```

`packages/revenant-core/vitest.config.ts` sets `environment: 'node'`, `include: ['test/**/*.test.ts']`, and `testTimeout: 30_000` for the property tests. The `node` environment provides no DOM globals, which is how the tests prove Requirement 11.6. `test/contracts.types.ts` does not match the `include` pattern, so Vitest never runs it; the Type_Check compiles it.

### C6. Data contract (`packages/revenant-core/src/contracts.ts`)

The file contains types only and imports nothing (Requirement 15.5).

```ts
// Data_Contract: UI-facing types and the RevenantEngine interface. Types only.

export type ConnectionSoulState = 'alive' | 'undead' | 'resurrecting';
export type DevicePeerId = 'device-a' | 'device-b';
export type MergePolicy = 'append-only' | 'lww-logical-clock-audit';
export type CheckpointStatus = 'unvisited' | 'clear' | 'alert';
export type LedgerEntryType = 'sale' | 'expense';

/** Unix epoch milliseconds (UTC) taken from the engine's Time_Source. */
export type EpochMillis = number;

export interface LedgerEntry {
  /** Unique across both replicas. */
  readonly id: string;
  /** Positive whole number of Indonesian Rupiah (IDR). The sign comes from `type`. */
  readonly amount: number;
  readonly type: LedgerEntryType;
  /** Note written at creation. Never changes; corrections go to `noteOverride`. */
  readonly note: string;
  /** Peer that created the entry. */
  readonly deviceId: DevicePeerId;
  /** The creating Peer's Logical_Clock value at creation. */
  readonly logicalClock: number;
  readonly createdAt: EpochMillis;
  /** Editable (lww-logical-clock-audit). */
  readonly voided: boolean;
  /** Editable (lww-logical-clock-audit). Absent until a Peer sets it. */
  readonly noteOverride?: string;
}

export interface PatrolCheckpoint {
  readonly id: string;
  readonly postName: string;
  /** Editable (lww-logical-clock-audit). */
  readonly status: CheckpointStatus;
  /** Editable (lww-logical-clock-audit). */
  readonly note: string;
  /** Peer of the latest applied edit of this checkpoint. */
  readonly deviceId: DevicePeerId;
  /** Logical clock of the latest applied edit of this checkpoint. */
  readonly logicalClock: number;
  /** Time_Source timestamp of the latest applied edit of this checkpoint. */
  readonly updatedAt: EpochMillis;
}

/** Registry of synced entity types. Every entry needs a merge policy (Requirement 20.5). */
export interface SyncedEntityMap {
  'ledger-entry': LedgerEntry;
  'patrol-checkpoint': PatrolCheckpoint;
}
export type SyncedEntityType = keyof SyncedEntityMap;

type EditableFieldsOf<M extends { readonly [E in SyncedEntityType]: keyof SyncedEntityMap[E] }> = M;

/** Fields a command may change after creation. The constraint rejects names that are not entity fields. */
export type EditableFieldMap = EditableFieldsOf<{
  'ledger-entry': 'voided' | 'noteOverride';
  'patrol-checkpoint': 'status' | 'note';
}>;
export type EditableField<E extends SyncedEntityType> = EditableFieldMap[E];
export type EditableFieldValue<E extends SyncedEntityType, F extends EditableField<E>> = Exclude<
  SyncedEntityMap[E][F & keyof SyncedEntityMap[E]],
  undefined
>;

/** Input of appendLedgerEntry: amount, type, and note only. */
export type NewLedgerEntryInput = Pick<LedgerEntry, 'amount' | 'type' | 'note'>;
/** Patch of editLedgerMeta: optional voided and optional noteOverride only. */
export type LedgerMetaPatch = Partial<Pick<LedgerEntry, EditableField<'ledger-entry'>>>;
/** Patch of updateCheckpoint: optional status and optional note only. */
export type CheckpointPatch = Partial<Pick<PatrolCheckpoint, EditableField<'patrol-checkpoint'>>>;

/** One resolved Conflict of one editable field. */
export interface ConflictRecordOf<E extends SyncedEntityType, F extends EditableField<E>> {
  readonly id: string;
  readonly entityType: E;
  readonly entityId: string;
  readonly field: F;
  /** Value of the device-a edit. */
  readonly valueA: EditableFieldValue<E, F>;
  /** Value of the device-b edit. */
  readonly valueB: EditableFieldValue<E, F>;
  /** Logical clock of the device-a edit. */
  readonly clockA: number;
  /** Logical clock of the device-b edit. */
  readonly clockB: number;
  readonly winnerDevice: DevicePeerId;
  readonly winningValue: EditableFieldValue<E, F>;
  readonly policy: MergePolicy;
  readonly reason: string;
  readonly resolvedAt: EpochMillis;
}

/** Discriminated union over (entityType, field). Narrowing on both gives the exact value type. */
export type ConflictResolutionRecord = {
  [E in SyncedEntityType]: { [F in EditableField<E>]: ConflictRecordOf<E, F> }[EditableField<E>];
}[SyncedEntityType];

/** Shape of a merge policy declaration. Editable fields must use lww-logical-clock-audit. */
export type MergePolicyDeclarationFor<
  Entities extends object,
  Editable extends { readonly [E in keyof Entities]: keyof Entities[E] },
> = {
  readonly [E in keyof Entities]: {
    readonly record: MergePolicy;
    readonly fields: {
      readonly [F in keyof Entities[E]]-?: F extends Editable[E] ? 'lww-logical-clock-audit' : MergePolicy;
    };
  };
};
export type MergePolicyDeclaration = MergePolicyDeclarationFor<SyncedEntityMap, EditableFieldMap>;

export interface PeerSnapshot {
  readonly peer: DevicePeerId;
  readonly soulState: ConnectionSoulState;
  /** Canonical order: createdAt, logicalClock, deviceId, id, ascending. */
  readonly ledgerEntries: readonly LedgerEntry[];
  /** Canonical order: id, ascending. */
  readonly checkpoints: readonly PatrolCheckpoint[];
  readonly pendingOpsCount: number;
  readonly logicalClock: number;
}

export interface EngineSnapshot {
  readonly peers: { readonly [P in DevicePeerId]: PeerSnapshot };
  /** Conflict_Audit_Log in creation order. */
  readonly conflictAuditLog: readonly ConflictResolutionRecord[];
  readonly mergeRitualInProgress: boolean;
}

export interface MergeRitualSummary {
  /** Pending_Ops delivered from each Peer by this Merge Ritual. */
  readonly mergedOpsCount: { readonly [P in DevicePeerId]: number };
  /** Records created by this Merge Ritual, in creation order. */
  readonly conflicts: readonly ConflictResolutionRecord[];
}

export type EngineErrorCode =
  | 'INVALID_PEER'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'PEER_UNDEAD'
  | 'MERGE_RITUAL_IN_PROGRESS';

export type EngineListener = () => void;
export type Unsubscribe = () => void;

/**
 * The engine every Revenant app uses. Command methods return Promises. Consumers read state
 * only through getSnapshot() and subscribe(). A rejected command leaves all state unchanged.
 */
export interface RevenantEngine {
  /** Registers the listener and returns a function that removes it. */
  subscribe(listener: EngineListener): Unsubscribe;
  /** Immutable snapshot; the same reference until the state changes. */
  getSnapshot(): EngineSnapshot;
  severSignal(peer: DevicePeerId): Promise<void>;
  restoreSignal(peer: DevicePeerId): Promise<void>;
  triggerMergeRitual(): Promise<MergeRitualSummary>;
  appendLedgerEntry(peer: DevicePeerId, input: NewLedgerEntryInput): Promise<LedgerEntry>;
  editLedgerMeta(peer: DevicePeerId, entryId: string, patch: LedgerMetaPatch): Promise<LedgerEntry>;
  updateCheckpoint(peer: DevicePeerId, postId: string, patch: CheckpointPatch): Promise<PatrolCheckpoint>;
  getPendingOpsCount(peer: DevicePeerId): number;
  getConflictAuditLog(): readonly ConflictResolutionRecord[];
  resetSampleData(): Promise<void>;
}
```

Notes:

- `EditableFieldsOf` makes a misspelled editable field, or a registry entry without an `EditableFieldMap` entry, a type error.
- `MergePolicyDeclarationFor` is generic so that type-level tests can prove Requirement 20.5 against an extended registry without editing the source (see Testing Strategy).
- The contract names no Mock_Engine type (Requirement 31.2). `MockEngineConfig` lives in `mock-engine.ts`.

### C7. Merge policy declaration (`merge-policy.ts`)

```ts
import type { MergePolicyDeclaration } from './contracts';

export const MERGE_POLICY_DECLARATION = deepFreeze({
  'ledger-entry': {
    record: 'append-only',
    fields: {
      id: 'append-only',
      amount: 'append-only',
      type: 'append-only',
      note: 'append-only',
      deviceId: 'append-only',
      logicalClock: 'append-only',
      createdAt: 'append-only',
      voided: 'lww-logical-clock-audit',
      noteOverride: 'lww-logical-clock-audit',
    },
  },
  'patrol-checkpoint': {
    record: 'lww-logical-clock-audit',
    fields: {
      id: 'append-only',
      postName: 'append-only',
      status: 'lww-logical-clock-audit',
      note: 'lww-logical-clock-audit',
      deviceId: 'lww-logical-clock-audit',
      logicalClock: 'lww-logical-clock-audit',
      updatedAt: 'lww-logical-clock-audit',
    },
  },
} as const satisfies MergePolicyDeclaration);
```

- `deepFreeze` is a small local helper that freezes nested objects and returns its argument with its type unchanged.
- `record` describes whole records. Ledger records are only ever added (union by `id`). Checkpoint records form a fixed set from the Seed_Data and merge field by field.
- An `append-only` field is set once at creation and never changes. A `lww-logical-clock-audit` field may change after creation; concurrent changes resolve by last-writer-wins on (logical clock, Peer), and each Conflict on an editable field produces one audit record.
- The checkpoint fields `deviceId`, `logicalClock`, and `updatedAt` are edit metadata. They follow the applied edit with the highest logical clock (Requirement 28.6) and never produce their own records, because a Conflict exists only for editable fields.

### C8. Conflict resolver (`conflict-resolver.ts`)

Pure functions, exported from the package entry so a Phase 4 engine applies the same rule (Requirement 31.5).

```ts
export interface FieldEdit<V> {
  readonly peer: DevicePeerId;
  readonly clock: number;
  readonly value: V;
}

export interface LwwOutcome<V> {
  readonly winner: FieldEdit<V>;
  /** True when both clocks were equal and the device-b rule decided. */
  readonly tieBreak: boolean;
}

/** Higher logical clock wins; equal clocks resolve to device-b. Argument order does not matter. */
export function pickLwwWinner<V>(x: FieldEdit<V>, y: FieldEdit<V>): LwwOutcome<V>;

export interface ConflictInput<E extends SyncedEntityType, F extends EditableField<E>> {
  readonly entityType: E;
  readonly entityId: string;
  readonly field: F;
  /** One edit per Peer, in either order. */
  readonly edits: readonly [FieldEdit<EditableFieldValue<E, F>>, FieldEdit<EditableFieldValue<E, F>>];
  readonly id: string;
  readonly resolvedAt: EpochMillis;
}

/** Builds the ConflictResolutionRecord of one Conflict. */
export function resolveConflict<E extends SyncedEntityType, F extends EditableField<E>>(
  input: ConflictInput<E, F>,
): ConflictRecordOf<E, F>;

/** The reason text of a record. */
export function formatConflictReason(clockA: number, clockB: number, winner: DevicePeerId): string;
```

`resolveConflict` behavior:

1. Throws `RevenantEngineError('INVALID_INPUT')` when both edits come from the same Peer or carry equal values; such input is not a Conflict.
2. Assigns the `device-a` edit to `valueA` and `clockA` and the `device-b` edit to `valueB` and `clockB`, whatever the argument order.
3. Picks the winner with `pickLwwWinner` and copies `winnerDevice` and `winningValue` from it.
4. Sets `policy` to `MERGE_POLICY_DECLARATION[entityType].fields[field]`, which is always `lww-logical-clock-audit`.
5. Sets `reason` with `formatConflictReason`, and copies `id` and `resolvedAt` from the input.
6. Returns a frozen record.

Implementation note from the type check: TypeScript cannot index the declaration with the generic `field` directly, so the reference implementation reads the policy through a `Readonly<Record<string, MergePolicy>>` view of `MERGE_POLICY_DECLARATION[entityType].fields`, with a fallback required by `noUncheckedIndexedAccess`.

Reason templates, with `${winner}` being `device-a` or `device-b`:

- Different clocks: `Last-writer-wins by logical clock: device-a edit at clock ${clockA}, device-b edit at clock ${clockB}. ${winner} wins with the higher clock.`
- Equal clocks: `Last-writer-wins by logical clock: device-a edit at clock ${clockA}, device-b edit at clock ${clockB}. Equal clocks, so the tie-break rule picks device-b.`

The word "tie-break" appears in the text exactly when the clocks are equal, which makes Requirement 29.5 testable.

### C9. Validation and errors (`validation.ts`, `errors.ts`)

`errors.ts`:

```ts
export class RevenantEngineError extends Error {
  override readonly name = 'RevenantEngineError';
  readonly code: EngineErrorCode;
  /** The invalid input field or parameter, when one applies (for example "amount" or "entryId"). */
  readonly field: string | undefined;
  constructor(code: EngineErrorCode, message: string, field?: string) {
    super(message);
    this.code = code;
    this.field = field;
  }
}
```

The constructor assigns fields in its body because `erasableSyntaxOnly` forbids parameter properties.

`validation.ts` (internal, not exported from the package entry):

| Function | Accepts | Throws |
|---|---|---|
| `assertPeer(peer, method)` | `'device-a'`, `'device-b'` | `INVALID_PEER` for any other value |
| `validateNewLedgerEntryInput(input)` | a plain object with exactly `amount`, `type`, `note` | `INVALID_INPUT` when the input is not an object, has an unknown key, has an `amount` that is not a positive safe integer, a `type` other than `'sale'` or `'expense'`, or a `note` that is not a string |
| `validateEntityId(value, 'entryId' \| 'postId', method)` | any string | `INVALID_INPUT` when the value is not a string |
| `validateLedgerMetaPatch(patch)` | a plain object with `voided` (boolean), `noteOverride` (string), or both | `INVALID_INPUT` when the patch is not an object, has an unknown key (named, for example "amount is not editable"), has no editable field, or has a value of the wrong type |
| `validateCheckpointPatch(patch)` | a plain object with `status` (CheckpointStatus), `note` (string), or both | `INVALID_INPUT` under the same rules, and when `status` is outside CheckpointStatus |

- A patch field counts as present when its value is not `undefined`, so `{ voided: undefined }` has no editable field.
- Each validator returns a frozen copy that contains only the present fields, so later caller-side mutation of the argument cannot reach engine state.
- The type guards per editable field live in one map typed as `{ [E in SyncedEntityType]: { [F in EditableField<E>]: (value: unknown) => value is EditableFieldValue<E, F> } }`. A new editable field without a guard is a type error. The key order of this map is the canonical field order used by the merge.
- When several fields are invalid, the error names the first in this order: `amount`, `type`, `note` for inputs, and the key order of the guard map for patches.

### C10. Ordering and seed data (`ordering.ts`, `seed-data.ts`)

`ordering.ts` exports `compareLedgerEntries`, `compareCheckpoints`, `sortLedgerEntries`, and `sortCheckpoints`. The sort functions return new frozen arrays and never reorder their input. Comparison keys are listed under DD-10.

`seed-data.ts` exports `SEED_LEDGER_ENTRIES`, `SEED_PATROL_CHECKPOINTS`, and `SEED_LOGICAL_CLOCK`, the highest `logicalClock` in the Seed_Data, computed from the two lists (15). All values are frozen constants; timestamps come from `Date.UTC(...)` calls with fixed arguments. The data is listed under Data Models.

### C11. MockRevenantEngine (`mock-engine.ts`)

```ts
export interface MockEngineConfig {
  /** Milliseconds both Peers stay resurrecting during a Merge Ritual. Default 1500. Finite and at least 0. */
  readonly mergeRitualDurationMs?: number;
  /** Time_Source: epoch milliseconds. Default () => Date.now(). Must return finite numbers. */
  readonly now?: () => EpochMillis;
  /** Waits for the ritual duration. Default: a setTimeout-based wait. Tests inject a controllable wait. */
  readonly delay?: (ms: number) => Promise<void>;
}

export class MockRevenantEngine implements RevenantEngine {
  constructor(config?: MockEngineConfig);
  // ...every RevenantEngine member
}
```

When the options are provided, the constructor throws `RangeError` for a `mergeRitualDurationMs` that is negative or not finite, and `TypeError` for a `now` or `delay` that is not a function. It then loads the Seed_Data into both replicas, sets both signals on, both clocks to `SEED_LOGICAL_CLOCK`, both queues empty, and the audit log empty, and builds the first snapshot.

**Command behavior.** Rejections are listed in the order the engine checks them.

| Method | Rejects with | Completes without change when | Effect when accepted | Snapshots published |
|---|---|---|---|---|
| `severSignal(p)` | `INVALID_PEER`; `MERGE_RITUAL_IN_PROGRESS` | `p` is already undead | `p` becomes undead | 1 |
| `restoreSignal(p)` | `INVALID_PEER`; `MERGE_RITUAL_IN_PROGRESS` | `p` is already alive | `p` becomes alive; its Pending_Ops stay queued | 1 |
| `triggerMergeRitual()` | `PEER_UNDEAD`, naming each undead Peer | a ritual is in progress: returns that ritual's result | starts a ritual, waits, merges | 2 (start, completion) |
| `appendLedgerEntry(p, input)` | `INVALID_PEER`; `INVALID_INPUT` | never | creates the entry, then delivers or queues it | 1 |
| `editLedgerMeta(p, entryId, patch)` | `INVALID_PEER`; `INVALID_INPUT`; `NOT_FOUND` | never | patches the entry, then delivers or queues the edit | 1 |
| `updateCheckpoint(p, postId, patch)` | `INVALID_PEER`; `INVALID_INPUT`; `NOT_FOUND` | never | patches the checkpoint and its edit metadata, then delivers or queues the edit | 1 |
| `resetSampleData()` | `MERGE_RITUAL_IN_PROGRESS` | never | restores the construction state | 1 |
| `getPendingOpsCount(p)` | throws `INVALID_PEER` synchronously | not applicable | returns the length of `p`'s queue | 0 |
| `getConflictAuditLog()` | none | not applicable | returns `getSnapshot().conflictAuditLog` | 0 |
| `subscribe(listener)` | none | the listener is already registered | registers the listener | 0 |

All command methods are `async`. Their state changes happen synchronously inside the call, before the returned Promise settles; the contract does not promise this to UI code, so a Phase 4 engine may apply changes later.

**Mutation pipeline** (`appendLedgerEntry`, `editLedgerMeta`, `updateCheckpoint`):

```text
mutate(peer, args):
  assertPeer(peer)                                   -> INVALID_PEER
  validate ids and input or patch                    -> INVALID_INPUT
  find the target in replica[peer] (edits only)      -> NOT_FOUND
  inSync := mode = In_Sync                           // evaluated before the change
  clock  := clocks[peer] + 1
  at     := now()                                    // appendLedgerEntry and updateCheckpoint only
  entity := frozen result of the entity factory (canonical key order, no undefined fields):
              append:      ledgerEntry({ id: "ledger-" + peer + "-" + clock, ...input, deviceId: peer,
                                         logicalClock: clock, createdAt: at, voided: false })
              ledger edit: ledgerEntry({ ...entry, ...patch })
              checkpoint:  patrolCheckpoint({ ...checkpoint, ...patch, deviceId: peer,
                                              logicalClock: clock, updatedAt: at })
  commit (no step below can fail):
    clocks[peer] := clock
    replica[peer].put(entity)
    if inSync:
      replica[other].put(entity)
      clocks[other] := max(clocks[other], clock)
    else:
      pending[peer].push(op)                         // exactly one op, whatever the patch size
  publish()
  return entity
```

**Merge Ritual.** `triggerMergeRitual()` checks for a running ritual first and returns its Promise when there is one (Requirement 28.10). Otherwise it rejects when a Peer is undead. It then sets the ritual state, publishes (both Peers `resurrecting`, `mergeRitualInProgress: true`), and awaits `delay(mergeRitualDurationMs)`. Mutations accepted meanwhile join the queues. When the wait resolves, the engine runs the merge:

```text
completeRitual():
  opsA, opsB := pending[device-a], pending[device-b]
  resolvedAt := now()                                // one Time_Source call per completed ritual
  1. Ledger union: add every append in opsA to replica[device-b] and every append in opsB to
     replica[device-a]. Appends carry the entry as created; later edits travel separately.
  2. Last edits: for each Peer, walk its queue in order and keep, per (entityType, entityId, field),
     the last edit's { peer, clock, value }. For checkpoints, also keep the Peer's last
     { peer, clock, at } per postId.
  3. Fields, in canonical order (entity type in registry order, entityId by code units,
     field in guard-map order):
       a, b := last edit of device-a, last edit of device-b
       if a and b exist and a.value !== b.value:
         record := resolveConflict({ entityType, entityId, field, edits: [a, b],
                                     id: "conflict-" + (log.length + records.length + 1), resolvedAt })
         value  := record.winningValue; records.push(record)
       else:
         value  := (a ?? b).value                    // one-sided edit, or equal values
       write value into that field in both replicas
  4. Checkpoint metadata: for each checkpoint edited in opsA or opsB, take the
     pickLwwWinner of the two Peers' last metadata (or the only one) and write its
     peer, clock, and at into deviceId, logicalClock, and updatedAt in both replicas.
  5. clocks[device-a] := clocks[device-b] := max(clocks[device-a], clocks[device-b])
     pending[device-a] := pending[device-b] := []
     log := log followed by records; ritual := none
  6. publish()
  return frozen { mergedOpsCount: { device-a: |opsA|, device-b: |opsB| }, conflicts: records }
```

Why both replicas end identical: at the start of every partition the replicas are identical, because the engine was In_Sync. During the partition each replica changes only through its own queued ops. The merge writes the same final value of every touched field, and the same metadata of every touched checkpoint, into both replicas, and the union adds each missing entry as created before its edits are applied. Untouched fields keep the shared value from the start of the partition.

If `delay` rejects, the engine ends the ritual without merging: both Peers return to `alive`, the queues stay as they are, the engine publishes once, and the ritual's Promise rejects with the wait's error. The engine never stays `resurrecting`.

**Publication.** `publish()` builds a new snapshot from the current state, freezes it, stores it, and then notifies listeners:

- Each listener registered when the notification starts is called once, unless it unsubscribes before its turn.
- A listener that throws does not stop the others or fail the command. The engine re-throws the error in a microtask (`queueMicrotask`), so it surfaces in the console, and Vitest reports it as an unhandled error.
- Calls that change nothing (the no-op rows above) and rejected calls publish nothing, so the snapshot reference stays the same and no listener runs.

**Snapshot building.** For each Peer: `soulState` is `resurrecting` during a ritual, otherwise `alive` or `undead` from the Peer's signal; `ledgerEntries` and `checkpoints` are the canonical sorted frozen arrays of the replica; `pendingOpsCount` is the queue length; `logicalClock` is the clock. `conflictAuditLog` is the frozen log array itself, which is replaced, not mutated, when records are appended. `getConflictAuditLog()` therefore returns the same reference until the log changes.

### C12. Package entry (`index.ts`)

```ts
export type * from './contracts';
export { MERGE_POLICY_DECLARATION } from './merge-policy';
export { formatConflictReason, pickLwwWinner, resolveConflict } from './conflict-resolver';
export type { ConflictInput, FieldEdit, LwwOutcome } from './conflict-resolver';
export { RevenantEngineError } from './errors';
export { MockRevenantEngine } from './mock-engine';
export type { MockEngineConfig } from './mock-engine';
```

This covers Requirement 11.3: every Data_Contract type, the Merge_Policy_Declaration, the Conflict_Resolver, and `MockRevenantEngine`.

### C13. App skeletons

Both apps share one shape. Values differ as follows:

| Item | Peti Kas | Ronda |
|---|---|---|
| Package name | `@revenant/peti-kas` | `@revenant/ronda` |
| Dev port | 5173 | 5174 |
| `<title>` and manifest `name` | Peti Kas — Offline Night-Market Cashbox | Ronda — Offline Neighborhood Night-Watch Log |
| Manifest `short_name` | Peti Kas | Ronda |
| Base surface, `background_color`, `theme_color` | `#F4EFE6` | `#121417` |
| Base text ink | `#1C1917` (15.27:1) | `#D7DCE2` (13.38:1) |
| Placeholder count line | `Handset A holds {n} ledger lines.` (`n` = device-a ledger entries) | `Handset A holds {n} patrol posts.` (`n` = device-a checkpoints) |
| Icon mark | carbon ruled ledger frame on paper | amber lantern ring (`#F59E0B`) inside an aluminum ring on slate-iron |

`apps/peti-kas/package.json`:

```json
{
  "name": "@revenant/peti-kas",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "tsc --noEmit && vite build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@revenant/core": "*",
    "react": "^19.3.1",
    "react-dom": "^19.3.1"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.3.5",
    "@types/react": "^19.3.0",
    "@types/react-dom": "^19.3.0",
    "@vitejs/plugin-react": "^6.3.0",
    "tailwindcss": "^4.3.5",
    "vite": "^8.3.8"
  }
}
```

`apps/peti-kas/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["ES2023", "DOM"],
    "jsx": "react-jsx",
    "types": ["vite/client", "node"]
  },
  "include": ["src", "vite.config.ts"]
}
```

`apps/peti-kas/vite.config.ts`:

```ts
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Fixed port: Peti Kas always serves at http://localhost:5173 (Requirement 10.3).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true },
});
```

`apps/peti-kas/index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" type="image/png" href="/icons/icon-192.png" />
    <title>Peti Kas — Offline Night-Market Cashbox</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`apps/peti-kas/src/index.css`:

```css
@import "tailwindcss" source("..");

/* Phase 1 base surface (Requirement 14.3). Palette and font tokens arrive with the Phase 2 style tile. */
@layer base {
  html {
    background-color: #F4EFE6;
    color: #1C1917;
    font-family: "Space Grotesk", ui-sans-serif, system-ui, sans-serif;
  }
}
```

The font stack names the steering typeface without loading any font file; the browser falls back to the system sans-serif face.

`src/engine.ts`, the Engine_Composition_Module (Requirements 31.3 and 31.4):

```ts
import { MockRevenantEngine, type RevenantEngine } from '@revenant/core';

// The only file in this app that names a concrete engine. Phase 4 replaces this expression.
export const engine: RevenantEngine = new MockRevenantEngine();
```

`src/useEngineSnapshot.ts`:

```ts
import { useSyncExternalStore } from 'react';
import type { EngineSnapshot } from '@revenant/core';
import { engine } from './engine';

// Module-level functions: stable references, and no reliance on method binding.
const subscribe = (listener: () => void) => engine.subscribe(listener);
const getSnapshot = () => engine.getSnapshot();

export function useEngineSnapshot(): EngineSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot);
}
```

`src/App.tsx` renders a `<main>` with an `<h1>` holding the app name, a `<p>` holding the subtitle, and a `<p>` holding the count line. It uses only static Tailwind utilities (for example `min-h-dvh`, `px-6`, `py-12`, `text-3xl`, `font-semibold`) and the base ink inherited from `html`. `src/main.tsx` imports `./index.css` and renders `<App />` inside `<StrictMode>` into `#root`, throwing an error if `#root` is missing. No source file contains emoji, `<select>`, or `rounded-xl`.

`public/manifest.webmanifest` for Peti Kas:

```json
{
  "name": "Peti Kas — Offline Night-Market Cashbox",
  "short_name": "Peti Kas",
  "start_url": "/",
  "display": "standalone",
  "background_color": "#F4EFE6",
  "theme_color": "#F4EFE6",
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png", "purpose": "any" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png", "purpose": "any" }
  ]
}
```

Ronda's manifest uses the Ronda values from the table. Both files are UTF-8 without a byte order mark, because the names contain an em dash and a byte order mark breaks `JSON.parse`. Vite serves `public/` at the site root in dev and copies it into `dist` on build.

**`/style-tile` readiness (Requirement 14.2).** Vite's default `appType: 'spa'` answers unknown paths such as `/style-tile` with the app's `index.html` and status 200 (verified in the spike). Phase 2 adds the route content without dev-server changes.

### C14. Tooling scripts

**`scripts/generate-placeholder-icons.mjs`.** Uses only `node:fs` and `node:zlib` (`deflateSync`, `crc32`; available since Node 22.2). It writes 8-bit RGB PNG files by painting each pixel with a small function of its normalized coordinates, then writes the signature and the IHDR, IDAT, and IEND chunks with CRC-32 checksums. Output: `apps/peti-kas/public/icons/icon-192.png`, `icon-512.png`, `apps/ronda/public/icons/icon-192.png`, and `icon-512.png`. It runs once during the Foundation_Setup with `node scripts/generate-placeholder-icons.mjs`; its output is committed, and it is not part of any build.

**`scripts/foundation-checks.test.mjs`.** Uses `node:test`, `node:assert/strict`, `node:fs`, `node:path`, and `node:child_process`. It runs `git` and `npx --no -- tsc`, where `--no` stops npx from downloading an unrelated package if TypeScript is missing. The individual checks are listed under Testing Strategy.

## Data Models

### LedgerEntry

| Field | Type | Policy | Set by | Changes after creation |
|---|---|---|---|---|
| `id` | string | append-only | engine (`ledger-<peer>-<clock>`) or Seed_Data | never |
| `amount` | number, positive safe integer, IDR | append-only | input | never |
| `type` | `'sale' \| 'expense'` | append-only | input | never |
| `note` | string | append-only | input | never |
| `deviceId` | DevicePeerId | append-only | acting Peer | never |
| `logicalClock` | number | append-only | acting Peer's new Logical_Clock | never |
| `createdAt` | EpochMillis | append-only | Time_Source | never |
| `voided` | boolean | lww-logical-clock-audit | `false` at creation | `editLedgerMeta`, Merge Ritual |
| `noteOverride` | string, optional | lww-logical-clock-audit | absent at creation | `editLedgerMeta`, Merge Ritual |

The engine builds every entry with one factory that writes keys in this order and omits `noteOverride` while it is unset. It never stores `noteOverride: undefined`, so deep equality between replicas does not depend on how an entry was built.

### PatrolCheckpoint

| Field | Type | Policy | Set by | Changes after creation |
|---|---|---|---|---|
| `id` | string | append-only | Seed_Data | never |
| `postName` | string | append-only | Seed_Data | never |
| `status` | CheckpointStatus | lww-logical-clock-audit | Seed_Data | `updateCheckpoint`, Merge Ritual |
| `note` | string | lww-logical-clock-audit | Seed_Data | `updateCheckpoint`, Merge Ritual |
| `deviceId` | DevicePeerId | lww-logical-clock-audit (edit metadata) | latest applied edit | every applied edit |
| `logicalClock` | number | lww-logical-clock-audit (edit metadata) | latest applied edit | every applied edit |
| `updatedAt` | EpochMillis | lww-logical-clock-audit (edit metadata) | latest applied edit | every applied edit |

### ConflictResolutionRecord

| Field | Type | Source |
|---|---|---|
| `id` | string | `conflict-<n>`, where `n` is the record's 1-based position in the Conflict_Audit_Log |
| `entityType` | `'ledger-entry' \| 'patrol-checkpoint'` | the conflicted entity's registry key |
| `entityId` | string | the conflicted entity's `id` |
| `field` | an editable field of `entityType` | the conflicted field |
| `valueA`, `clockA` | field value type, number | the `device-a` edit with `device-a`'s highest clock for the field |
| `valueB`, `clockB` | field value type, number | the `device-b` edit with `device-b`'s highest clock for the field |
| `winnerDevice`, `winningValue` | DevicePeerId, field value type | the edit chosen by `pickLwwWinner` |
| `policy` | MergePolicy | `MERGE_POLICY_DECLARATION[entityType].fields[field]` |
| `reason` | string | `formatConflictReason(clockA, clockB, winnerDevice)` |
| `resolvedAt` | EpochMillis | the Time_Source value taken once when the ritual completes |

### Engine snapshot

```text
EngineSnapshot (frozen)
├── peers
│   ├── device-a: PeerSnapshot { peer, soulState, ledgerEntries[], checkpoints[], pendingOpsCount, logicalClock }
│   └── device-b: PeerSnapshot { same fields }
├── conflictAuditLog: ConflictResolutionRecord[]   creation order
└── mergeRitualInProgress: boolean
```

Every object and array in a snapshot is frozen, including the entities, which are shared with the engine's replicas and with returned command results.

### Internal engine state

```ts
interface PeerState {
  signal: 'on' | 'off';                          // alive or undead outside a ritual
  clock: number;                                 // Logical_Clock
  ledger: Map<string, LedgerEntry>;              // id to frozen entry
  checkpoints: Map<string, PatrolCheckpoint>;    // id to frozen checkpoint
  pending: PendingOp[];                          // accepted, undelivered, in acceptance order
}

type PendingOp =
  | { readonly kind: 'append-ledger-entry'; readonly peer: DevicePeerId; readonly clock: number;
      readonly entry: LedgerEntry }
  | { readonly kind: 'edit-ledger-meta'; readonly peer: DevicePeerId; readonly clock: number;
      readonly entryId: string; readonly patch: LedgerMetaPatch }
  | { readonly kind: 'update-checkpoint'; readonly peer: DevicePeerId; readonly clock: number;
      readonly postId: string; readonly patch: CheckpointPatch; readonly at: EpochMillis };

interface EngineState {
  peers: Record<DevicePeerId, PeerState>;
  ritual: { readonly result: Promise<MergeRitualSummary> } | null;
  auditLog: readonly ConflictResolutionRecord[];  // frozen, replaced on append
  snapshot: EngineSnapshot;                       // cached, frozen
  listeners: Set<EngineListener>;
}
```

The snapshot exposes all of this state except the contents of the Pending_Op queues (it shows their lengths), the ritual's Promise, and the listener set. Generated ids follow from the clocks and the log length, so no hidden counter exists. A reset empties the queues and the log and restores the Seed_Data and clocks, which is why `resetSampleData()` produces a snapshot deep-equal to a new engine's.

### Identifiers and timestamps

| Item | Format | Uniqueness argument |
|---|---|---|
| Seed ledger entry | `seed-ledger-01` to `seed-ledger-09` | fixed |
| Created ledger entry | `ledger-<peer>-<clock>`, for example `ledger-device-a-16` | A Peer's own stamps strictly increase, because each accepted Mutation stamps `clock + 1` and clocks never decrease before a reset; the Peer id prefix separates the Peers. |
| Checkpoint | `post-01` to `post-06` | fixed; checkpoints are never created |
| Conflict record | `conflict-<n>` | `n` is the 1-based position in the log, which only grows until a reset empties it |

All timestamps are `EpochMillis` numbers from the Time_Source. The engine calls the Time_Source exactly once per accepted `appendLedgerEntry`, once per accepted `updateCheckpoint`, and once per completed Merge Ritual, and at no other time.

### Seed_Data

Night market on 31 October 2026, Asia/Jakarta time (UTC+7). Every seeded entry has `voided: false` and no `noteOverride`.

| id | type | amount (IDR) | note | deviceId | logicalClock | createdAt (UTC) |
|---|---|---|---|---|---|---|
| seed-ledger-01 | expense | 50000 | Sewa lapak malam ini | device-a | 1 | 2026-10-31 10:05 |
| seed-ledger-02 | expense | 22000 | Gas elpiji 3 kg | device-a | 2 | 2026-10-31 10:20 |
| seed-ledger-03 | sale | 30000 | Martabak manis cokelat keju | device-a | 3 | 2026-10-31 11:10 |
| seed-ledger-04 | sale | 15000 | Es teh manis, 3 gelas | device-b | 4 | 2026-10-31 11:25 |
| seed-ledger-05 | sale | 25000 | Martabak telur spesial | device-b | 5 | 2026-10-31 11:40 |
| seed-ledger-06 | expense | 12000 | Es batu, 2 kantong | device-b | 6 | 2026-10-31 12:00 |
| seed-ledger-07 | sale | 56000 | Martabak manis kacang, 2 loyang | device-a | 7 | 2026-10-31 12:30 |
| seed-ledger-08 | sale | 8000 | Es jeruk, 2 gelas | device-b | 8 | 2026-10-31 12:45 |
| seed-ledger-09 | sale | 20000 | Pisang bakar keju | device-a | 9 | 2026-10-31 13:05 |

Night watch in RT 03 on the same night. The three unvisited posts carry the route set-up edit at 20:30 local time; the visited posts carry their latest visit.

| id | postName | status | note | deviceId | logicalClock | updatedAt (UTC) |
|---|---|---|---|---|---|---|
| post-01 | Pos Kamling RT 03 | clear | Lampu pos menyala, buku jaga diisi | device-a | 13 | 2026-10-31 14:00 |
| post-02 | Gerbang Perumahan Utara | clear | Portal dikunci pukul 22.00 | device-b | 14 | 2026-10-31 15:05 |
| post-03 | Masjid Al-Ikhlas | alert | Motor tanpa pelat parkir di halaman | device-a | 15 | 2026-10-31 15:20 |
| post-04 | Lapangan Voli | unvisited | (empty string) | device-b | 10 | 2026-10-31 13:30 |
| post-05 | Gang Melati | unvisited | (empty string) | device-a | 11 | 2026-10-31 13:30 |
| post-06 | Pos Ronda Balai Warga | unvisited | (empty string) | device-b | 12 | 2026-10-31 13:30 |

This satisfies Requirements 21.2 to 21.5: 9 ledger entries with both types, positive whole-Rupiah amounts, non-empty notes, and both Peers as authors; 6 checkpoints with unique names and every status; fixed ids, clocks, and timestamps. `SEED_LOGICAL_CLOCK` is 15, so both Peers start at 15 and the first accepted Mutation is stamped 16.

### Canonical ordering

- Ledger entries: ascending by `createdAt`, then `logicalClock`, then `deviceId`, then `id`. The `id` is unique, so the order is total.
- Checkpoints: ascending by `id` (`post-01` to `post-06`, the patrol route order).
- Strings compare by UTF-16 code units with `<` and `>`, never with `localeCompare`, so the order does not depend on the runtime locale.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

This feature uses property-based testing for its pure core only: the canonical ordering, the Conflict_Resolver, and the Mock_Engine state machine. The repository files, steering content, manifests, and dev-server behavior are covered by example checks, smoke checks, and integration steps in the Testing Strategy instead.

Terms used below:

- A *reachable state* is the state of an engine after any generated sequence of commands, including signal changes, Mutations, Merge Rituals, rejected calls, and resets.
- A *partition scenario* is a generated run that starts In_Sync (optionally with In_Sync Mutations), severs one or both Peers, applies Mutations by either Peer, restores both Peers, optionally applies Mutations during the ritual, and completes a Merge Ritual.
- The *scenario oracle* computes expected merge results from the scenario's own accepted calls and their stamped clocks, using only the rule "last edit per Peer per field; higher clock wins; equal clocks pick `device-b`". It does not reuse engine code.

### Property 1: Canonical order is permutation-independent

*For any* list of ledger entries with distinct ids and any permutation of that list, `sortLedgerEntries` returns deep-equal arrays for both, and each adjacent pair in the result is ascending by (`createdAt`, `logicalClock`, `deviceId`, `id`); likewise, *for any* list of checkpoints with distinct ids and any permutation, `sortCheckpoints` returns deep-equal arrays ascending by `id`.

**Validates: Requirements 22.6**

### Property 2: Conflict records follow last-writer-wins by logical clock

*For any* entity type, editable field of that type, entity id, record id, resolution time, and pair of edits from different Peers with different values and any non-negative clocks (equal clocks included), `resolveConflict` returns a record whose `winnerDevice` is the Peer with the higher clock, or `device-b` when the clocks are equal; whose `winningValue` is that edit's value; whose `valueA` and `clockA` come from the `device-a` edit and `valueB` and `clockB` from the `device-b` edit; whose `policy` equals `MERGE_POLICY_DECLARATION[entityType].fields[field]`; whose `id` and `resolvedAt` equal the inputs; and whose `reason` contains `clock <clockA>`, `clock <clockB>`, and the winner's Peer id, and contains `tie-break` exactly when the clocks are equal.

**Validates: Requirements 29.1, 29.2, 29.4, 29.5**

### Property 3: Conflict resolution is independent of argument order

*For any* valid conflict input, calling `resolveConflict` with the two edits in swapped order returns a record deep-equal to the original, and *for any* two edits `x` and `y`, `pickLwwWinner(x, y)` and `pickLwwWinner(y, x)` pick the same edit and report the same `tieBreak`.

**Validates: Requirements 29.10**

### Property 4: Mutations stamp clocks and route by connectivity

*For any* reachable state and any accepted Mutation by Peer P, P's Logical_Clock increases by exactly 1 and the resulting edit carries the new value; if the engine was In_Sync before the call, the result appears in both replicas, the other Peer's clock becomes the greater of its previous value and the new clock, and both Pending_Op counts stay 0; otherwise the result appears only in P's replica, the other Peer's replica and clock are unchanged, and P's Pending_Op count increases by exactly 1 whatever the number of fields in the patch. After every step of any command sequence, `getPendingOpsCount(peer)` equals `getSnapshot().peers[peer].pendingOpsCount` and equals the number of that Peer's accepted Mutations since the last completed Merge Ritual or reset that were not delivered while In_Sync.

**Validates: Requirements 22.8, 24.1, 24.2, 27.1, 27.2, 27.3, 27.4**

### Property 5: Mutation results carry exactly the requested change

*For any* reachable state, Peer P, and valid call: `appendLedgerEntry` resolves with an entry that has the input's `amount`, `type`, and `note`, `deviceId` P, `logicalClock` equal to P's new clock, `createdAt` equal to the Time_Source value of that call, `voided` false, and no `noteOverride`; `editLedgerMeta` resolves with P's previous copy of the entry with only the patched fields replaced; `updateCheckpoint` resolves with P's previous copy of the checkpoint with only the patched fields replaced and with `deviceId`, `logicalClock`, and `updatedAt` set to P, P's new clock, and that call's Time_Source value. In every case the resolved object is deep-equal to the copy now held in P's replica.

**Validates: Requirements 25.1, 25.2, 26.1, 26.2**

### Property 6: Rejected commands change nothing

*For any* reachable state and any invalid call (a `peer` outside the DevicePeerId union; a ledger input with an invalid `amount`, `type`, or `note` or an unknown key; a patch that is empty, ill-typed, has a `status` outside CheckpointStatus, or has an unknown key; an `entryId` or `postId` absent from the acting replica; `severSignal`, `restoreSignal`, or `resetSampleData` during a Merge Ritual; or `triggerMergeRitual` while a Peer is undead), the call rejects with a `RevenantEngineError` with the documented code and a message that names the invalid field, the unknown id, or every undead Peer; afterwards `getSnapshot()` returns the same reference as before the call, no listener has been called, and both Logical_Clocks and both Pending_Op counts are unchanged.

**Validates: Requirements 21.7, 22.7, 23.5, 23.6, 24.5, 25.4, 25.5, 26.3, 26.4, 26.5, 26.6, 27.5, 28.9**

### Property 7: Signal commands are idempotent transitions

*For any* reachable state outside a Merge Ritual and any Peer P, `severSignal(P)` on an alive P makes P undead and changes nothing else; `restoreSignal(P)` on an undead P makes P alive and leaves both replicas, both clocks, and both Pending_Op counts unchanged; and `severSignal(P)` on an undead P or `restoreSignal(P)` on an alive P resolves with the same snapshot reference as before and calls no listener.

**Validates: Requirements 23.1, 23.2, 23.3, 23.4**

### Property 8: Replica invariants hold after every step

*For any* command sequence, after every step and for each Peer: ledger ids are unique within the replica, and an id held by both replicas refers to entries with identical `id`, `amount`, `type`, `note`, `deviceId`, `logicalClock`, and `createdAt`; those fields of every entry equal the values the entry had when first observed; every entry observed in a replica is still in that replica unless `resetSampleData()` has run since; and the Peer's Logical_Clock is greater than or equal to the `logicalClock` of every ledger entry and checkpoint in its replica.

**Validates: Requirements 24.4, 25.3, 25.6, 25.7**

### Property 9: Snapshot references and notifications track state changes exactly

*For any* command sequence interleaved with `subscribe` calls and unsubscribe calls, the reference returned by `getSnapshot()` changes exactly when a call publishes a state change (every accepted command except the documented no-ops, and twice per Merge Ritual), each listener that is subscribed at a publication is called exactly once for it, and no listener is called after its unsubscribe function has run.

**Validates: Requirements 22.1, 22.2, 22.3, 22.4**

### Property 10: Consumers cannot change engine state through snapshots

*For any* reachable state and any attempted property write, property deletion, or array mutation on any object or array reachable from `getSnapshot()` or `getConflictAuditLog()`, the attempt has no effect on the engine: the next `getSnapshot()` result is deep-equal to a structured copy taken before the attempt.

**Validates: Requirements 22.5**

### Property 11: The Merge Ritual has a resurrecting phase that absorbs new work

*For any* reachable state with both Peers alive, after `triggerMergeRitual()` and before its wait completes: a snapshot with both Peers `resurrecting` and `mergeRitualInProgress` true has been published while both replicas and both Pending_Op counts are still as before the call; each Mutation accepted in this phase increases the acting Peer's Pending_Op count by 1; a second `triggerMergeRitual()` call resolves with the same summary as the first, and only one merge runs; and after completion, the summary's `mergedOpsCount` includes the Mutations accepted during the phase, and their results are present in both replicas.

**Validates: Requirements 28.1, 28.2, 28.10, 28.11**

### Property 12: A completed Merge Ritual converges both replicas

*For any* reachable state with both Peers alive, when the Merge Ritual completes, both Peers are `alive`, `mergeRitualInProgress` is false, both Pending_Op counts are 0, both Logical_Clocks equal the greater of the two clocks just before completion, the two replicas hold deep-equal ledger lists and deep-equal checkpoint lists, and every ledger id present in either replica before completion is present exactly once in each replica with its `amount` and `type` unchanged.

**Validates: Requirements 24.3, 27.6, 28.3, 28.4, 28.5**

### Property 13: Conflict records exist exactly for concurrent edits with different values

*For any* partition scenario, the records created by the Merge Ritual, which are also the records listed in its summary, are exactly one per (entity, editable field) whose last `device-a` Pending_Op edit and last `device-b` Pending_Op edit carry different values, in canonical order, with `valueA`, `clockA`, `valueB`, `clockB`, `winnerDevice`, and `winningValue` equal to the scenario oracle's; each record's field is assigned `lww-logical-clock-audit` by the Merge_Policy_Declaration; edits delivered while In_Sync, one-sided edits, and concurrent edits with equal values produce no record; and `mergedOpsCount` equals each Peer's Pending_Op count just before completion.

**Validates: Requirements 28.7, 29.1, 29.2, 29.3, 29.7, 29.8, 29.9, 29.11**

### Property 14: The merge writes exactly the expected values into both replicas

*For any* partition scenario, after the Merge Ritual, each field touched by a Pending_Op holds the scenario oracle's final value in both replicas (the record's `winningValue` for a Conflict, otherwise the touching Peer's last value or the shared equal value); each touched checkpoint's `deviceId`, `logicalClock`, and `updatedAt` come from the Pending_Op edit of that checkpoint with the highest logical clock across both Peers, with equal clocks resolved to `device-b`; and every field and checkpoint not touched by a Pending_Op keeps its pre-merge value, so a Merge Ritual with no Pending_Ops changes no data.

**Validates: Requirements 28.6, 28.8, 29.6**

### Property 15: The audit log is the ordered history of all merges

*For any* command sequence that does not call `resetSampleData()`, `getConflictAuditLog()` is deep-equal to the concatenation, in completion order, of the `conflicts` arrays of every completed Merge Ritual summary, and its record ids are `conflict-1` to `conflict-n` without repeats; *for any* sequence that ends with `resetSampleData()`, the log is empty.

**Validates: Requirements 29.12, 29.13**

### Property 16: Reset restores the seed scene

*For any* command sequence that leaves no Merge Ritual in progress, `resetSampleData()` resolves, and the resulting snapshot is deep-equal to the snapshot of a newly constructed engine with the same configuration.

**Validates: Requirements 21.6**

### Property 17: Identical inputs give identical snapshots

*For any* command sequence, two engines constructed with the same configuration and with Time_Sources that return the same sequence of values, receiving the same calls in the same order with ritual waits released at the same points, hold deep-equal snapshots after every call, and every call resolves with deep-equal values in both engines or rejects with the same error code in both.

**Validates: Requirements 30.1**

### Property 18: Wall-clock time never influences clocks, ids, or merge outcomes

*For any* command sequence and any two Time_Sources whose values are distinct from each other and from the seed timestamps, two engines with the same configuration hold, after every call, snapshots that are deep-equal once every `createdAt`, `updatedAt`, and `resolvedAt` field is removed and each ledger list is sorted by `id`; and every timestamp in either snapshot that does not come from the Seed_Data is a value returned by that engine's own Time_Source.

**Validates: Requirements 24.6, 30.2, 30.3**

## Error Handling

### Engine errors

Every rejection is a `RevenantEngineError` with a `code`, a message that starts with the method name, and a `field` when one input field or parameter is at fault. Values are rendered in messages with `JSON.stringify` for strings (cut to 40 characters) and with `String` or `typeof` for other values, so a hostile input cannot flood the message.

| Code | Raised by | Condition | Example message | `field` |
|---|---|---|---|---|
| `INVALID_PEER` | every command method with a `peer` parameter; `getPendingOpsCount` throws it synchronously | `peer` is not `'device-a'` or `'device-b'` | `severSignal: peer must be "device-a" or "device-b"; received "device-c".` | `peer` |
| `INVALID_INPUT` | `appendLedgerEntry` | input not an object, unknown key, bad `amount`, `type`, or `note` | `appendLedgerEntry: amount must be a positive safe integer of Rupiah; received -5.` | `amount`, `type`, `note`, or the unknown key |
| `INVALID_INPUT` | `editLedgerMeta`, `updateCheckpoint` | id not a string, patch not an object, unknown key, no editable field, wrong value type, `status` outside CheckpointStatus | `editLedgerMeta: field "amount" is not editable; editable fields are voided, noteOverride.` | the offending key, `entryId`, `postId`, or `patch` |
| `NOT_FOUND` | `editLedgerMeta`, `updateCheckpoint` | id absent from the acting Peer's replica | `editLedgerMeta: no ledger entry with entryId "ledger-device-a-16" in the device-b replica.` | `entryId` or `postId` |
| `PEER_UNDEAD` | `triggerMergeRitual` | one or both Peers undead | `triggerMergeRitual: device-a and device-b are undead; restore their signals before the Merge Ritual.` | none |
| `MERGE_RITUAL_IN_PROGRESS` | `severSignal`, `restoreSignal`, `resetSampleData` | a Merge Ritual is in progress | `resetSampleData: a Merge Ritual is in progress; wait for it to finish.` | none |
| `INVALID_INPUT` | `resolveConflict` | both edits from the same Peer, or equal values | `resolveConflict: edits must come from different peers.` | `edits` |

Guarantees:

- **Validate, then commit.** Each command checks everything in the order listed in C11 before it changes anything. The commit steps cannot throw, so a rejected call never leaves partial state, never publishes, and never notifies.
- **Deterministic precedence.** When several problems exist, the first check in order decides the code. For example, an invalid `peer` during a ritual reports `INVALID_PEER`.
- **No-ops are not errors.** Severing an undead Peer and restoring an alive Peer resolve normally without a state change (Requirements 23.3 and 23.4).

### Engine runtime faults

| Fault | Handling |
|---|---|
| A listener throws | The engine catches the error, finishes notifying the other listeners, completes the command normally, and re-throws the error in a microtask so it is reported. |
| The injected `delay` rejects | The ritual ends without merging: both Peers return to `alive`, the queues are kept, one snapshot is published, and the ritual's Promise rejects with the wait's error. |
| Invalid configuration | The constructor throws `RangeError` (duration) or `TypeError` (`now`, `delay`) before any state exists. |
| A caller mutates an input object after the call | No effect: validators copy inputs and patches before storing them. |
| A consumer mutates a snapshot | No effect: snapshots and entities are frozen. Writes throw `TypeError` in strict-mode code and are ignored in sloppy-mode code. |

### Toolchain and setup failures

| Failure | Detection | Handling |
|---|---|---|
| A dev port is already in use | Vite exits because `strictPort` is set | concurrently stops the other server through `--kill-others`. The developer frees the port (`Get-NetTCPConnection -State Listen -LocalPort 5173` shows the owning process) and restarts. |
| `npx tsc` before `npm install` | npx offers to download an unrelated package named `tsc` | Always run `npm install` first and decline the prompt. The foundation checks call `npx --no -- tsc`, which fails instead of downloading. |
| A file is missing from a workspace program | Foundation check compares `--listFilesOnly` with the files on disk | Fix the workspace `include` list. |
| A Tailwind class is missing from the CSS | Foundation check on the built CSS | Use complete static class names (steering rule); never build class names from fragments. |
| A parent git repository exists | `git rev-parse --show-toplevel` prints a parent folder | Stop and ask the user before creating a nested repository. |
| The `@revenant` scope is published by someone else | `npm ls @revenant/core` shows a registry version instead of a link | Not expected: npm links a workspace whenever its version satisfies the range (`*`), and the foundation check fails if the link is missing. All three packages are `private`. |
| PowerShell blocks `npm.ps1` | PowerShell reports that running scripts is disabled | Run `npm.cmd` or adjust the user's execution policy; the repository does not change system settings. |

## Testing Strategy

### Tools

| Layer | Tool | Location | Command |
|---|---|---|---|
| Type-level tests | TypeScript 7.0 (`@ts-expect-error` and type assertions) | `packages/revenant-core/test/contracts.types.ts` | `npm run typecheck` |
| Unit and example tests | Vitest 5.1 | `packages/revenant-core/test/*.test.ts` | `npm test` |
| Property tests | fast-check 4.10 inside Vitest | `packages/revenant-core/test/*.properties.test.ts` | `npm test` |
| Repository checks | Node test runner (`node:test`), Node built-ins only | `scripts/foundation-checks.test.mjs` | `npm run check:repo` |
| Integration steps | PowerShell commands run during the Foundation_Setup | listed below | manual |

`npm run verify` runs the type checks, the Vitest suite, the builds, and the repository checks in that order. The repository checks run after the build because one of them inspects the built CSS.

### Property-based testing

- **Library.** fast-check 4.10.3 with Vitest 5.1.1. Properties use `fc.assert(fc.property(...))` or `fc.assert(fc.asyncProperty(...))`; command-sequence properties use `fc.commands` with `fc.asyncModelRun`. No property-testing code is written from scratch.
- **Iterations.** Every property test passes `{ numRuns: 100 }` or more explicitly to `fc.assert`.
- **One test per property.** Each of the 18 properties is implemented by exactly one property-based test.
- **Tagging.** Each property test starts with a comment in this format:

  ```ts
  // Feature: revenant-foundation, Property 13: Conflict records exist exactly for concurrent edits with different values
  ```

- **Determinism and replay.** Failures print the fast-check seed and path; command-based tests also print the `replayPath`. A failing case is replayed by passing `{ seed, path, endOnFailure: true }` to `fc.assert` and `replayPath` to `fc.commands`, as the fast-check documentation describes.
- **No real timers.** Property tests inject an immediate or manually released `delay` and a counting Time_Source, so a 100-run property finishes in milliseconds instead of waiting on Windows timer resolution.

Test support modules in `packages/revenant-core/test/support/`:

| Module | Contents |
|---|---|
| `harness.ts` | `createHarness(options)` returns an engine wired to a counting Time_Source (start and step configurable, every value recorded) and a manual `delay` with `releaseNext()` and `pendingWaits()`, plus a listener that counts notifications. |
| `arbitraries.ts` | Generators: valid and invalid Peers (other strings, numbers, `null`, `undefined`, objects); valid amounts (biased to realistic Rupiah, full safe-integer range included); invalid amounts (0, negatives, fractions, `NaN`, infinities, `2 ** 53`, strings, booleans, `null`); entry types; notes; ledger and checkpoint patches with one or two fields, values drawn from small pools so that concurrent edits often collide; empty and ill-typed patches; unknown ids; command sequences of up to 40 commands whose edit targets are chosen by index into the acting replica at run time. |
| `scenario.ts` | The partition-scenario generator and runner. The runner records every accepted call, its resolved value, and the acting Peer's clock after the call. |
| `oracle.ts` | Computes, from a recorded scenario only, the expected records, final field values, and checkpoint metadata. |

Property-to-test mapping:

| Test file | Properties |
|---|---|
| `ordering.properties.test.ts` | 1 |
| `conflict-resolver.properties.test.ts` | 2, 3 |
| `mock-engine.commands.properties.test.ts` | 4, 5, 6, 7, 8, 9, 10 |
| `mock-engine.merge.properties.test.ts` | 11, 12, 13, 14, 15 |
| `mock-engine.determinism.properties.test.ts` | 16, 17, 18 |

### Example and edge-case tests (Vitest)

Unit tests cover fixed facts and specific scenarios; the property tests cover input variation.

| Test file | Cases | Requirements |
|---|---|---|
| `seed-data.test.ts` | A new engine has both Peers alive, 0 Pending_Ops, an empty log, clocks 15, and the seed lists in both replicas; seed counts, types, amounts, notes, authors, names, and statuses; two engines with different Time_Sources have deep-equal initial snapshots | 21.1 to 21.5 |
| `merge-policy.test.ts` | Declaration values for both entity types and every field; the entry exports `MERGE_POLICY_DECLARATION`, `resolveConflict`, `pickLwwWinner`, `formatConflictReason`, `RevenantEngineError`, and `MockRevenantEngine` as separate values | 20.1 to 20.4, 11.3, 31.5 |
| `mock-engine.examples.test.ts` | Runs with `window` and `document` absent and completes a full sever, edit, restore, and merge flow; the tie-break demo from the Architecture section, step by step; two concurrent `triggerMergeRitual()` calls resolve with the same summary; with Vitest fake timers, duration 0 completes once timers run, and duration 50 is still `resurrecting` at 49 ms and completes at 50 ms; a throwing listener does not block other listeners or reject the command, and its error is re-thrown through `queueMicrotask`; a rejecting `delay` ends the ritual without merging; constructor `RangeError` and `TypeError` cases; message content for `amount`, `entryId`, and two undead Peers | 11.6, 28.10, 28.12, error handling |

### Type-level tests (`test/contracts.types.ts`)

The file is part of core's tsconfig `include`, so `npx tsc --noEmit` compiles it, and an `@ts-expect-error` line that stops producing an error fails the Type_Check.

| Check | Requirements |
|---|---|
| Exact unions for `ConnectionSoulState`, `DevicePeerId`, `MergePolicy`, `CheckpointStatus`, `entityType` (mutual assignability with the literal unions) | 15.1 to 15.4, 18.2 |
| Exact key sets and field types of `LedgerEntry`, `PatrolCheckpoint`, and each `ConflictResolutionRecord` member | 16.1 to 16.3, 17.1, 17.2, 18.1, 18.4 |
| `@ts-expect-error` for extra keys in `NewLedgerEntryInput`, `LedgerMetaPatch` (`amount`, `note`, `id`), and `CheckpointPatch` (`postName`, `deviceId`) | 16.5, 16.6, 17.4 |
| `@ts-expect-error` for a ledger record naming `status` and for a `status` record carrying a boolean; narrowing on `entityType` alone leaves `field` typed as exactly that entity type's editable fields; narrowing on `entityType` and `field` yields the exact value type | 18.1, 18.3 |
| `RevenantEngine` has exactly the 11 members; `getSnapshot`, `getPendingOpsCount`, `getConflictAuditLog` return non-Promise types; command methods return Promises; every `peer` parameter is `DevicePeerId`; `subscribe` returns `() => void`; snapshot shape | 19.1 to 19.7 |
| `@ts-expect-error` when assigning `MERGE_POLICY_DECLARATION` to `MergePolicyDeclarationFor` over a registry extended with a new `LedgerEntry` field, and over a registry extended with a new entity type | 20.5 |
| `const engine: RevenantEngine = new MockRevenantEngine()` compiles, and the class declares `implements RevenantEngine` | 31.1 |
| Every contract type imports from `../src/index` | 11.3 |

### Repository checks (`scripts/foundation-checks.test.mjs`)

| Check | Requirements |
|---|---|
| `git rev-parse --show-toplevel` equals the workspace root | 1.1 |
| LICENSE exists, its normalized body equals the embedded SPDX MIT text, and it has the line `Copyright (c) 2026 Revenant contributors` | 2.1 to 2.3 |
| `.gitignore` lists the 8 patterns; `git check-ignore -q --no-index` ignores the 8 listed paths and keeps the 3 Kiro paths | 3.1 to 3.3 |
| Both steering files exist and start with the `inclusion: always` front matter; required phrases and literal values are present (direction name, prohibitions, surface colors, fonts, `tabular-nums`, 44 px, import rules, policy literals, AI API ban) | 4.1 to 4.4, 5.1 to 5.3, 6.1 to 6.6, 7.1 to 7.3, 8.1 to 8.6 |
| Every ratio in the steering token tables equals the WCAG ratio recomputed from the hex values (two decimals); each state ink row carries the hex value that Requirements 6.1, 6.2, 6.4, and 6.5 assign to its token (`#92400E` for `ink-resurrecting-paper`); in every row, with no exception, the ratios against the row's own surfaces (paper: `#F4EFE6`; dark: `#121417` and `#0F1114`) appear without parentheses and reach 4.5:1 unrounded, the ratios against the other group's surfaces appear in parentheses, and the Status cell reads `Pass` | 6.4, 6.7, 6.8 |
| Root `package.json` is private, declares exactly `packages/*` and `apps/*`, and has the `dev`, `dev:peti-kas`, `dev:ronda`, `typecheck`, and `build` scripts; script bodies contain no single quotes and no inline environment assignments | 9.1, 10.1, 10.2, 10.5, 10.6, 10.7 |
| Exactly one `package-lock.json` outside `node_modules`, at the root | 9.3 |
| `realpath(node_modules/@revenant/core)` is `packages/revenant-core` | 9.4 |
| Both Vite configs declare a numeric `port` and `strictPort: true`, and the ports differ | 10.3 |
| Core has `package.json`, `tsconfig.json`, `src/contracts.ts`, `src/mock-engine.ts`; no `dependencies`; no React, React DOM, Vite, or Tailwind packages; `contracts.ts` has no imports | 11.1, 11.2, 11.4, 15.5, 31.2 |
| Import-boundary scan of core and app sources: specifiers match the import table in the Architecture section, and every bare specifier's package is declared in that workspace's `package.json` | 8.4, 11.5, 12.5, 12.6 |
| Apps have the expected files, dependencies, and plugins, and `src` contains only `.ts`, `.tsx`, and `.css` files | 12.1, 12.2 |
| `index.html` links `/manifest.webmanifest`; the manifest parses as JSON and has the required fields and exact values; each listed icon exists in `public` and its PNG header states 192×192 or 512×512 | 13.1 to 13.5 |
| `App.tsx` contains the app name and subtitle; `index.css` sets the base surface color; every text color in `index.css` and `App.tsx` reaches 4.5:1 against the surface | 14.1, 14.3, 14.4 |
| App `src` files and `index.html` contain no Extended_Pictographic character (allowing ©, ®, ™), no `<select`, and no `rounded-xl` | 14.5 |
| Each app's `src/engine.ts` exports `engine` typed `RevenantEngine`; no other app file mentions `MockRevenantEngine` | 31.3, 31.4 |
| No package named `yjs`, `y-*`, `@y-*`, `idb`, `dexie`, `localforage`, or `fake-indexeddb` in any `package.json` or in the lockfile | 31.6 |
| For each workspace, `npx --no -- tsc --noEmit --listFilesOnly` lists every `.ts` and `.tsx` file of that workspace outside `node_modules` and `dist` | 32.2 |
| Each app's `dist` exists, and its CSS contains an escaped selector for every class token in `App.tsx` | 12.3, 12.4 |

### Integration steps (Foundation_Setup)

Run in Windows PowerShell 5.1 at the repository root. PowerShell 5.1 has no `&&`, so each command is its own line.

1. `npm install`, then confirm `$LASTEXITCODE` is 0 (Requirements 9.2, 32.1).
2. `npm run verify`, then confirm exit code 0 (Requirements 10.6, 10.7, 12.3, 32.2).
3. Type-error probe, in each workspace: add `export const typecheckProbe: number = 'probe';` to one source file, run `npx tsc --noEmit` in that folder and `npm run typecheck` at the root, confirm both exit non-zero, then remove the line (Requirements 10.6, 32.3).
4. Run `npm run dev:peti-kas`, confirm http://localhost:5173 serves the placeholder, stop it with Ctrl+C; repeat with `npm run dev:ronda` on port 5174 (Requirement 10.1).
5. Run `npm run dev`. In a second PowerShell window, run `(Invoke-WebRequest -UseBasicParsing http://localhost:5173/style-tile).StatusCode` and the same for port 5174 and for `/manifest.webmanifest` on both ports; confirm 200 each time. Open both URLs in a browser and confirm the name, subtitle, count line, and base surface (Requirements 10.2, 10.5, 13.1, 14.1, 14.2).
6. Press Ctrl+C in the first window. Run `Get-NetTCPConnection -State Listen -LocalPort 5173,5174 -ErrorAction SilentlyContinue` and confirm it prints nothing (Requirement 10.4).
7. Report the result of each workspace's Type_Check and the created folder structure (Requirement 32.4).

### Requirements traceability

| Requirement | Design elements | Verification |
|---|---|---|
| 1 Git repository | C1 | repo check; setup procedure |
| 2 MIT license | C1 | repo check |
| 3 Git ignore rules | C1 | repo check (`git check-ignore`) |
| 4 to 7 UI craft steering | C2 | repo checks; review of prose rules |
| 8 Architecture steering | C3 | repo checks |
| 9 Root workspace | C4 | repo checks; integration step 1 |
| 10 Root scripts | C4, C13, DD-4 | repo checks; integration steps 2 to 6 |
| 11 Core package | C5, C12, DD-2 | repo checks; unit tests; type-level tests |
| 12 App skeletons | C13, DD-5 | repo checks; integration step 2 |
| 13 PWA manifests | C13, C14 | repo checks; integration step 5 |
| 14 Placeholder and style tile readiness | C13 | repo checks; integration step 5 |
| 15 to 19 Data contract and engine interface | C6 | type-level tests |
| 20 Merge policy declaration | C6, C7 | unit tests; type-level tests |
| 21 Seed data and reset | C10, C11 | unit tests; Properties 6, 16 |
| 22 Subscription and snapshots | C11, DD-7 | Properties 1, 4, 6, 9, 10 |
| 23 Signal control | C11 | Properties 6, 7 |
| 24 Logical clocks | C11 | Properties 4, 6, 8, 12, 18 |
| 25 Append-only ledger | C9, C11 | Properties 5, 6, 8 |
| 26 Ledger edits and checkpoint updates | C9, C11 | Properties 5, 6 |
| 27 Pending ops and live delivery | C11, DD-9 | Properties 4, 6, 12 |
| 28 Merge Ritual | C11 | Properties 6, 11, 12, 13, 14; unit tests for 28.10 and 28.12 |
| 29 Conflict resolver | C8, C11 | Properties 2, 3, 13, 14, 15 |
| 30 Determinism | C11, DD-8 | Properties 17, 18 |
| 31 Engine replaceability | C6, C12, C13 | type-level tests; unit tests; repo checks |
| 32 Installation and verification | DD-1, C4 | repo checks; integration steps 1 to 3 and 7 |

Criteria verified only by the manual integration steps: running the dev scripts (10.1, 10.2), Ctrl+C shutdown (10.4), serving the manifest and `/style-tile` (13.1, 14.2), the visual placeholder check (14.1), and the type-error probe (32.3). For Requirement 10.5, the repository check enforces script syntax that both `cmd.exe` and `/bin/sh` accept, and step 5 confirms Windows PowerShell; a run under macOS, Linux, or WSL confirms POSIX shells when such a machine is available. Criteria verified by review only: 1.2 (procedural), the prose quality of the steering rules (4.4, 6.3, 6.6), the documentation comments of 16.4, 17.3, and 18.5, and 32.4 (setup report).
