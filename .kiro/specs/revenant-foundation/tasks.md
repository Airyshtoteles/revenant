# Implementation Plan: Revenant Foundation (Phase 0 and Phase 1)

## Overview

The plan builds the repository in the order the toolchain needs. Git, the license, and the ignore rules come first, then the two always-included steering files. Next come the npm workspace, the core package scaffolding, and both app skeletons, which are installed and building before any core logic exists. The core package then grows one module at a time (data contract, errors and merge policy, conflict resolver, validation, ordering, seed data, mock engine), and `npx tsc --noEmit` keeps passing after every step. The last implementation step wires each app to the engine through its composition module. The plan ends with the required install, the Type_Check of every workspace, a type-error probe, and a report of the created folder structure.

Core and app code is TypeScript, as the design specifies; the two files in `scripts/` are plain JavaScript ES modules that use Node built-ins only. Commands run in Windows PowerShell 5.1 from the repository root unless a task names a workspace folder.

## Tasks

- [x] 1. Set up the git repository, license, and ignore rules
  - [x] 1.1 Initialize git only when the workspace root has no repository
    - Run `git -C <workspace root> rev-parse --show-toplevel` and follow the decision table in design C1: run `git init` when the command fails with "not a git repository", change nothing when it prints the workspace root, and stop and ask the user when it prints a parent folder
    - Create no commits, write no git configuration, and do not rename branches
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 Write the MIT `LICENSE` file
    - Use the SPDX `MIT` text verbatim with the title line `MIT License` and the line `Copyright (c) 2026 Revenant contributors`, including the permission notice and the warranty disclaimer (design C1)
    - _Requirements: 2.1, 2.2, 2.3_
  - [x] 1.3 Write `.gitignore` with the exact content listed in design C1
    - Keep every pattern from the listing; none of them may match `.kiro`, so steering and spec files stay tracked
    - _Requirements: 3.1, 3.2, 3.3_
  - [x]* 1.4 Write the repository checks for git, LICENSE, and .gitignore
    - Create `scripts/foundation-checks.test.mjs` (`node:test`, `node:assert/strict`, `node:fs`, `node:path`, `node:child_process` only) with shared helpers for the repository root, file reads, and running `git`
    - Check that `git rev-parse --show-toplevel` equals the workspace root, that the normalized LICENSE body equals the embedded SPDX MIT text and has the copyright line, that `.gitignore` lists the 8 patterns, and that `git check-ignore -q --no-index` ignores the 8 listed paths and keeps the 3 Kiro paths (design Testing Strategy, Repository checks)
    - Run `node --test scripts/foundation-checks.test.mjs`
    - _Requirements: 1.1, 2.1, 2.2, 2.3, 3.1, 3.2, 3.3_

- [x] 2. Write the Kiro steering files
  - [x] 2.1 Write `.kiro/steering/ui-craft.md`
    - Open the file with the `inclusion: always` front matter on its first three lines, then write every section in the design C2 table: Direction, Prohibited, the Peti Kas, Ronda, and Ritual Stage surfaces, State inks, Contrast rule, Typography, Touch targets, and Tailwind usage
    - Copy the state ink token table and the base ink table from design C2: each hex value appears only in its token row, ratios use two decimals, ratios against the other surface group stay in parentheses, and every Status cell reads `Pass` (`ink-resurrecting-paper` is `#92400E`); all other rules refer to token names, not hex values
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3_
  - [x] 2.2 Write `.kiro/steering/architecture.md`
    - Open the file with the `inclusion: always` front matter, then write the Packages, Import direction (including the import table from the design's Dependency rules), Engine boundary, Merge policies, Runtime constraints, and Tooling rules sections from design C3
    - Use the canonical policy literals `append-only` and `lww-logical-clock-audit`, and prohibit paid or external AI APIs in the runtime of every workspace
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_
  - [x]* 2.3 Add the steering checks to `scripts/foundation-checks.test.mjs`
    - Check the front matter of both files and the required phrases and literal values: direction name, prohibitions, surface colors, fonts, `tabular-nums`, 44 px targets, import rules, policy literals, and the AI API ban
    - Recompute every ratio in both ink tables with the WCAG 2.x relative luminance formula and compare it at two decimals; check that each state ink row carries the hex value its requirement assigns, that ratios against the row's own surfaces appear without parentheses and reach 4.5:1 unrounded, that ratios against the other group appear in parentheses, and that every Status cell reads `Pass`
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 5.1, 5.2, 5.3, 6.1, 6.2, 6.4, 6.5, 6.7, 6.8, 7.1, 7.2, 7.3, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6_

- [x] 3. Create the root workspace and the core package scaffolding
  - [x] 3.1 Write the root `package.json` and `tsconfig.base.json`
    - Use the exact listings in design C4: private root, workspaces `packages/*` and `apps/*`, the `engines` range, the `dev`, `dev:peti-kas`, `dev:ronda`, `typecheck`, `build`, `test`, `check:repo`, and `verify` scripts, and the root devDependencies `typescript`, `@types/node`, and `concurrently`
    - Script bodies use double quotes and `&&` only, with no inline environment assignments, so they run in `cmd.exe` and `/bin/sh`
    - _Requirements: 9.1, 10.1, 10.2, 10.4, 10.5, 10.6, 10.7, 31.6_
  - [x] 3.2 Write the core package manifest and configuration
    - Create `packages/revenant-core/package.json`, `tsconfig.json`, and `vitest.config.ts` from design C5: `exports` maps `.` to `./src/index.ts`, there is no `dependencies` field, devDependencies are only `vitest` and `fast-check`, `lib` is `ES2023` without DOM, and `include` lists `src`, `test`, and `vitest.config.ts`
    - Configure Vitest with `environment: 'node'`, `include: ['test/**/*.test.ts']`, and `testTimeout: 30_000`
    - _Requirements: 11.1, 11.4, 11.6, 31.6, 32.2_

- [x] 4. Scaffold the Peti Kas and Ronda app skeletons
  - [x] 4.1 Write the placeholder icon generator and generate the icons
    - Write `scripts/generate-placeholder-icons.mjs` with `node:fs` and `node:zlib` only (`deflateSync`, `crc32`): 8-bit RGB PNG files with signature, IHDR, IDAT, and IEND chunks and CRC-32 checksums (design C14, DD-12)
    - Paint the icon marks from the design C13 table (Peti Kas: carbon ruled ledger frame on paper; Ronda: amber lantern ring inside an aluminum ring on slate-iron), run `node scripts/generate-placeholder-icons.mjs` once, and confirm that `icon-192.png` and `icon-512.png` exist under `apps/peti-kas/public/icons/` and `apps/ronda/public/icons/`
    - _Requirements: 13.5_
  - [x] 4.2 Create the Peti Kas skeleton in `apps/peti-kas`
    - Write `package.json`, `tsconfig.json`, `vite.config.ts` (port 5173, `strictPort: true`), `index.html`, `public/manifest.webmanifest`, `src/main.tsx`, `src/index.css`, and `src/App.tsx` from the design C13 listings and the Peti Kas column of its table
    - `App.tsx` renders a `<main>` with an `<h1>` holding "Peti Kas" and a `<p>` holding "Offline Night-Market Cashbox", using static Tailwind classes only; the engine count line arrives in task 12.1
    - `index.css` starts with `@import "tailwindcss" source("..");` and sets the base surface `#F4EFE6` and the text ink `#1C1917`
    - Write the manifest and `index.html` with the file tools, as UTF-8 without a byte order mark (Windows PowerShell 5.1 `Set-Content` and `Out-File` add one, and a byte order mark breaks `JSON.parse`); use no emoji, `<select>`, or `rounded-xl`
    - _Requirements: 10.3, 12.1, 12.2, 12.4, 12.6, 13.1, 13.2, 13.3, 13.5, 14.1, 14.2, 14.3, 14.4, 14.5, 31.6, 32.2_
  - [x] 4.3 Create the Ronda skeleton in `apps/ronda`
    - Write the same files as task 4.2 with the Ronda values from the design C13 table: package `@revenant/ronda`, port 5174 with `strictPort: true`, name "Ronda — Offline Neighborhood Night-Watch Log", short name "Ronda", base surface `#121417`, and text ink `#D7DCE2`
    - `App.tsx` shows "Ronda" and "Offline Neighborhood Night-Watch Log"; apply the same encoding and content rules as task 4.2
    - _Requirements: 10.3, 12.1, 12.2, 12.4, 12.6, 13.1, 13.2, 13.4, 13.5, 14.1, 14.2, 14.3, 14.4, 14.5, 31.6, 32.2_
  - [x] 4.4 Install dependencies and confirm the skeleton type-checks and builds
    - Run `npm install` at the repository root and confirm `$LASTEXITCODE` is 0, that `package-lock.json` exists only at the root, and that `node_modules/@revenant/core` links to `packages/revenant-core`
    - Run `npm run typecheck` and `npm run build` at the root, confirm exit code 0 and both app `dist` folders, and fix any error in the files from tasks 3 and 4
    - _Requirements: 9.2, 9.3, 9.4, 10.6, 10.7, 12.3, 12.4, 32.2_
  - [x]* 4.5 Add the workspace and app skeleton checks to `scripts/foundation-checks.test.mjs`
    - Root `package.json` (private, exact workspaces, required scripts, no single quotes or inline environment assignments in script bodies); exactly one `package-lock.json` outside `node_modules`; `realpath(node_modules/@revenant/core)` is `packages/revenant-core`; both Vite configs declare a numeric `port` and `strictPort: true`, and the ports differ
    - App files, dependencies, and plugins, and app `src` holding only `.ts`, `.tsx`, and `.css` files; `index.html` links `/manifest.webmanifest`; the manifest parses and has the exact values; each listed icon exists and its PNG header states 192×192 or 512×512
    - `App.tsx` contains the app name and subtitle; `index.css` sets the base surface; every text color in `index.css` and `App.tsx` reaches 4.5:1 against the surface; app `src` and `index.html` contain no Extended_Pictographic character (allowing ©, ®, ™), no `<select`, and no `rounded-xl`
    - No `yjs`, `y-*`, `@y-*`, `idb`, `dexie`, `localforage`, or `fake-indexeddb` package in any `package.json` or in the lockfile; `npx --no -- tsc --noEmit --listFilesOnly` lists every `.ts` and `.tsx` file of each workspace outside `node_modules` and `dist`; each app's built CSS contains an escaped selector for every class token in its `App.tsx`
    - _Requirements: 9.1, 9.3, 9.4, 10.1, 10.2, 10.3, 10.5, 10.6, 10.7, 12.1, 12.2, 12.3, 12.4, 13.1, 13.2, 13.3, 13.4, 13.5, 14.1, 14.3, 14.4, 14.5, 31.6, 32.2_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Run `npm run typecheck` and `npm run build` at the root; run `npm run check:repo` if `scripts/foundation-checks.test.mjs` exists.

- [x] 6. Define the data contract
  - [x] 6.1 Write `packages/revenant-core/src/contracts.ts` and the first package entry
    - Write the design C6 listing: the five unions, `EpochMillis`, `LedgerEntry`, `PatrolCheckpoint`, `SyncedEntityMap`, the editable-field types, the input and patch types, `ConflictRecordOf` and the `ConflictResolutionRecord` union, `MergePolicyDeclarationFor` and `MergePolicyDeclaration`, the snapshot and summary types, `EngineErrorCode`, and `RevenantEngine`, with the documentation comments; the file imports nothing and names no mock engine type
    - Create `src/index.ts` with `export type * from './contracts';` and run `npx tsc --noEmit` in `packages/revenant-core`
    - _Requirements: 11.2, 11.3, 15.1, 15.2, 15.3, 15.4, 15.5, 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 17.1, 17.2, 17.3, 17.4, 18.1, 18.2, 18.3, 18.4, 18.5, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7, 20.5, 31.2_
  - [x]* 6.2 Write the contract type-level tests in `packages/revenant-core/test/contracts.types.ts`
    - Import every contract type from `../src/index`; assert the exact unions, the exact key sets and field types of `LedgerEntry`, `PatrolCheckpoint`, and each `ConflictResolutionRecord` member, and the `RevenantEngine` members, return types, and `peer` parameter types
    - Add `@ts-expect-error` lines for extra keys in `NewLedgerEntryInput`, `LedgerMetaPatch` (`amount`, `note`, `id`), and `CheckpointPatch` (`postName`, `deviceId`), for a ledger record naming `status`, and for a `status` record carrying a boolean; check that narrowing on `entityType` and `field` gives the exact value type
    - The file is compiled by the Type_Check, not run by Vitest
    - _Requirements: 11.3, 15.1, 15.2, 15.3, 15.4, 16.1, 16.2, 16.3, 16.5, 16.6, 17.1, 17.2, 17.4, 18.1, 18.2, 18.3, 18.4, 19.1, 19.2, 19.3, 19.4, 19.5, 19.6, 19.7_

- [x] 7. Implement the engine errors, the merge policy declaration, and the conflict resolver
  - [x] 7.1 Write `src/errors.ts` and `src/merge-policy.ts`
    - `RevenantEngineError` follows design C9: `name`, `code`, and `field` assigned in the constructor body, with no parameter properties (`erasableSyntaxOnly`)
    - `MERGE_POLICY_DECLARATION` follows design C7 with a local `deepFreeze` helper and `as const satisfies MergePolicyDeclaration`
    - Export `MERGE_POLICY_DECLARATION` and `RevenantEngineError` from `src/index.ts` and run the core Type_Check
    - _Requirements: 11.3, 20.1, 20.2, 20.3, 20.4, 20.5, 31.5_
  - [x]* 7.2 Add the Requirement 20.5 type-level tests to `test/contracts.types.ts`
    - Add `@ts-expect-error` assignments of `MERGE_POLICY_DECLARATION` to `MergePolicyDeclarationFor` over a registry extended with a new `LedgerEntry` field, and over a registry extended with a new entity type
    - _Requirements: 20.5_
  - [x] 7.3 Write `src/conflict-resolver.ts`
    - Implement `pickLwwWinner`, `resolveConflict` (the six steps in design C8, including the `INVALID_INPUT` rejection for edits from one Peer or with equal values), and `formatConflictReason` with the two reason templates, so that "tie-break" appears exactly when the clocks are equal
    - Read the policy through a `Readonly<Record<string, MergePolicy>>` view of the declaration's `fields`, as the design's implementation note describes
    - Export the three functions and the `ConflictInput`, `FieldEdit`, and `LwwOutcome` types from `src/index.ts`, then run the core Type_Check
    - _Requirements: 11.3, 29.1, 29.2, 29.4, 29.5, 29.10, 31.5_
  - [x]* 7.4 Write the property test for conflict records in `test/conflict-resolver.properties.test.ts`
    - **Property 2: Conflict records follow last-writer-wins by logical clock**
    - **Validates: Requirements 29.1, 29.2, 29.4, 29.5**
  - [x]* 7.5 Write the property test for argument-order independence in `test/conflict-resolver.properties.test.ts`
    - **Property 3: Conflict resolution is independent of argument order**
    - **Validates: Requirements 29.10**

- [x] 8. Implement input validation, canonical ordering, and seed data
  - [x] 8.1 Write `src/validation.ts`
    - Implement `assertPeer`, `validateNewLedgerEntryInput`, `validateEntityId`, `validateLedgerMetaPatch`, and `validateCheckpointPatch` from the design C9 table and rules: field presence ignores `undefined`, validators return frozen copies of the present fields only, the per-field type guards live in one map typed over `EditableField`, and the first invalid field in canonical order names the error
    - Build messages from design Error Handling: they start with the method name, strings are rendered with `JSON.stringify` and cut to 40 characters, and `field` is set when one field is at fault
    - Keep the module internal (not exported from `src/index.ts`)
    - _Requirements: 23.6, 25.4, 25.5, 26.5, 26.6_
  - [x] 8.2 Write `src/ordering.ts`
    - Implement `compareLedgerEntries`, `compareCheckpoints`, `sortLedgerEntries`, and `sortCheckpoints` with the DD-10 keys; compare strings by UTF-16 code units, never `localeCompare`; sort functions return new frozen arrays and never reorder their input
    - _Requirements: 22.6_
  - [x]* 8.3 Write the property test for canonical order in `test/ordering.properties.test.ts`
    - **Property 1: Canonical order is permutation-independent**
    - **Validates: Requirements 22.6**
  - [x] 8.4 Write `src/seed-data.ts`
    - Export `SEED_LEDGER_ENTRIES` (9 entries) and `SEED_PATROL_CHECKPOINTS` (6 posts) with the exact values from the design's Seed_Data tables, timestamps from `Date.UTC(...)` calls with fixed arguments, and every value frozen
    - Compute `SEED_LOGICAL_CLOCK` (15) as the highest `logicalClock` in the two lists
    - _Requirements: 21.2, 21.3, 21.4, 21.5_

- [x] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Run `npm run typecheck` at the root; run `npm test` if core has test files, and `npm run check:repo` if `scripts/foundation-checks.test.mjs` exists.

- [x] 10. Implement MockRevenantEngine
  - [x] 10.1 Write `src/mock-engine.ts` and complete the package entry
    - Implement `MockEngineConfig` and `MockRevenantEngine implements RevenantEngine` from design C11 and the internal state in Data Models: constructor validation (`RangeError`, `TypeError`), defaults (1500 ms, `Date.now`, a `setTimeout` wait), and Seed_Data loading shared by construction and `resetSampleData()`
    - Build cached frozen snapshots in canonical order; `publish()` notifies each registered listener once, isolates a throwing listener and re-throws its error through `queueMicrotask`, and no-op or rejected calls publish nothing
    - Implement the command table (rejection order, no-op cases, snapshot counts), the synchronous `INVALID_PEER` throw of `getPendingOpsCount`, and the mutation pipeline: validate, then commit; ids `ledger-<peer>-<clock>`; one Time_Source call per accepted `appendLedgerEntry` and `updateCheckpoint`; delivery to both replicas when In_Sync, otherwise exactly one Pending_Op
    - Implement the Merge Ritual: return the running ritual's Promise, reject with `PEER_UNDEAD` naming each undead Peer, publish the resurrecting snapshot, await the injected `delay`, run the `completeRitual` steps 1 to 6 with one Time_Source call, and resolve with the frozen summary; a rejecting `delay` ends the ritual without merging
    - Export `MockRevenantEngine` and the `MockEngineConfig` type from `src/index.ts` so that it covers everything in design C12, then run the core Type_Check
    - _Requirements: 11.2, 11.3, 11.5, 11.6, 21.1, 21.6, 21.7, 22.1, 22.2, 22.3, 22.4, 22.5, 22.6, 22.7, 22.8, 23.1, 23.2, 23.3, 23.4, 23.5, 23.6, 24.1, 24.2, 24.3, 24.4, 24.5, 24.6, 25.1, 25.2, 25.3, 25.6, 25.7, 26.1, 26.2, 26.3, 26.4, 27.1, 27.2, 27.3, 27.4, 27.5, 27.6, 28.1, 28.2, 28.3, 28.4, 28.5, 28.6, 28.7, 28.8, 28.9, 28.10, 28.11, 28.12, 29.3, 29.4, 29.6, 29.7, 29.8, 29.9, 29.11, 29.12, 29.13, 30.1, 30.2, 30.3, 31.1_
  - [x]* 10.2 Add the Requirement 31.1 type-level check to `test/contracts.types.ts`
    - Check that `const engine: RevenantEngine = new MockRevenantEngine()` compiles and that the class declares `implements RevenantEngine`
    - _Requirements: 31.1_
  - [x]* 10.3 Write the shared test support in `test/support/harness.ts` and `test/support/arbitraries.ts`
    - `createHarness(options)` returns an engine wired to a counting Time_Source that records every value, a manual `delay` with `releaseNext()` and `pendingWaits()`, and a notification-counting listener
    - Generators for valid and invalid Peers, amounts, entry types, notes, patches (values from small pools so concurrent edits collide), empty and ill-typed patches, unknown ids, and command sequences of up to 40 commands whose edit targets are picked by index at run time (design Testing Strategy table)
    - The property tests in tasks 10.7 to 10.22 depend on this sub-task
  - [x]* 10.4 Write the seed data unit tests in `test/seed-data.test.ts`
    - A new engine has both Peers alive, 0 Pending_Ops, an empty log, clocks 15, and the seed lists in both replicas; check the seed counts, types, amounts, notes, authors, names, and statuses; two engines with different Time_Sources have deep-equal initial snapshots
    - _Requirements: 21.1, 21.2, 21.3, 21.4, 21.5_
  - [x]* 10.5 Write the merge policy and package entry unit tests in `test/merge-policy.test.ts`
    - Check the declaration values for both entity types and every field, and that the package entry exports `MERGE_POLICY_DECLARATION`, `resolveConflict`, `pickLwwWinner`, `formatConflictReason`, `RevenantEngineError`, and `MockRevenantEngine` as separate values
    - _Requirements: 11.3, 20.1, 20.2, 20.3, 20.4, 31.5_
  - [x]* 10.6 Write the engine example tests in `test/mock-engine.examples.test.ts`
    - Full sever, edit, restore, and merge flow with `window` and `document` absent; the tie-break walkthrough from the design's sequence diagram step by step; two concurrent `triggerMergeRitual()` calls resolve with the same summary
    - With Vitest fake timers, a duration of 0 completes once timers run, and a duration of 50 is still `resurrecting` at 49 ms and completes at 50 ms
    - A throwing listener neither blocks other listeners nor rejects the command, and its error is re-thrown through `queueMicrotask`; a rejecting `delay` ends the ritual without merging; constructor `RangeError` and `TypeError` cases; message content for `amount`, `entryId`, and two undead Peers
    - _Requirements: 11.6, 25.4, 26.3, 28.9, 28.10, 28.12, 29.2, 29.5_
  - [x]* 10.7 Write the property test for clock stamping and routing in `test/mock-engine.commands.properties.test.ts`
    - **Property 4: Mutations stamp clocks and route by connectivity**
    - **Validates: Requirements 22.8, 24.1, 24.2, 27.1, 27.2, 27.3, 27.4**
  - [x]* 10.8 Write the property test for mutation results in `test/mock-engine.commands.properties.test.ts`
    - **Property 5: Mutation results carry exactly the requested change**
    - **Validates: Requirements 25.1, 25.2, 26.1, 26.2**
  - [x]* 10.9 Write the property test for rejected commands in `test/mock-engine.commands.properties.test.ts`
    - **Property 6: Rejected commands change nothing**
    - **Validates: Requirements 21.7, 22.7, 23.5, 23.6, 24.5, 25.4, 25.5, 26.3, 26.4, 26.5, 26.6, 27.5, 28.9**
  - [x]* 10.10 Write the property test for signal commands in `test/mock-engine.commands.properties.test.ts`
    - **Property 7: Signal commands are idempotent transitions**
    - **Validates: Requirements 23.1, 23.2, 23.3, 23.4**
  - [x]* 10.11 Write the property test for replica invariants in `test/mock-engine.commands.properties.test.ts`
    - **Property 8: Replica invariants hold after every step**
    - **Validates: Requirements 24.4, 25.3, 25.6, 25.7**
  - [x]* 10.12 Write the property test for snapshot references and notifications in `test/mock-engine.commands.properties.test.ts`
    - **Property 9: Snapshot references and notifications track state changes exactly**
    - **Validates: Requirements 22.1, 22.2, 22.3, 22.4**
  - [x]* 10.13 Write the property test for snapshot immutability in `test/mock-engine.commands.properties.test.ts`
    - **Property 10: Consumers cannot change engine state through snapshots**
    - **Validates: Requirements 22.5**
  - [x]* 10.14 Write the partition scenario support in `test/support/scenario.ts` and `test/support/oracle.ts`
    - The scenario generator and runner record every accepted call, its resolved value, and the acting Peer's clock after the call
    - The oracle computes the expected records, final field values, and checkpoint metadata from a recorded scenario alone, using only the rule "last edit per Peer per field; higher clock wins; equal clocks pick `device-b`", without importing engine code
    - The property tests in tasks 10.17 and 10.18 depend on this sub-task
  - [x]* 10.15 Write the property test for the resurrecting phase in `test/mock-engine.merge.properties.test.ts`
    - **Property 11: The Merge Ritual has a resurrecting phase that absorbs new work**
    - **Validates: Requirements 28.1, 28.2, 28.10, 28.11**
  - [x]* 10.16 Write the property test for convergence in `test/mock-engine.merge.properties.test.ts`
    - **Property 12: A completed Merge Ritual converges both replicas**
    - **Validates: Requirements 24.3, 27.6, 28.3, 28.4, 28.5**
  - [x]* 10.17 Write the property test for conflict record creation in `test/mock-engine.merge.properties.test.ts`
    - **Property 13: Conflict records exist exactly for concurrent edits with different values**
    - **Validates: Requirements 28.7, 29.1, 29.2, 29.3, 29.7, 29.8, 29.9, 29.11**
  - [x]* 10.18 Write the property test for merged values in `test/mock-engine.merge.properties.test.ts`
    - **Property 14: The merge writes exactly the expected values into both replicas**
    - **Validates: Requirements 28.6, 28.8, 29.6**
  - [x]* 10.19 Write the property test for the audit log in `test/mock-engine.merge.properties.test.ts`
    - **Property 15: The audit log is the ordered history of all merges**
    - **Validates: Requirements 29.12, 29.13**
  - [x]* 10.20 Write the property test for reset in `test/mock-engine.determinism.properties.test.ts`
    - **Property 16: Reset restores the seed scene**
    - **Validates: Requirements 21.6**
  - [x]* 10.21 Write the property test for identical inputs in `test/mock-engine.determinism.properties.test.ts`
    - **Property 17: Identical inputs give identical snapshots**
    - **Validates: Requirements 30.1**
  - [x]* 10.22 Write the property test for wall-clock independence in `test/mock-engine.determinism.properties.test.ts`
    - **Property 18: Wall-clock time never influences clocks, ids, or merge outcomes**
    - **Validates: Requirements 24.6, 30.2, 30.3**

- [x] 11. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.
  - Run `npm run typecheck` at the root; run `npm test` if core has test files, and `npm run check:repo` if `scripts/foundation-checks.test.mjs` exists.

- [x] 12. Wire both apps to the engine through their composition modules
  - [x] 12.1 Wire Peti Kas to the engine
    - Add `apps/peti-kas/src/engine.ts` (the only file that names `MockRevenantEngine`; it exports `engine` typed `RevenantEngine`) and `src/useEngineSnapshot.ts` with module-level `subscribe` and `getSnapshot` wrappers, both from the design C13 listings
    - Add the count line `Handset A holds {n} ledger lines.` to `App.tsx`, where `n` is the number of `device-a` ledger entries in the snapshot, using static Tailwind classes only (DD-13)
    - Run `npx tsc --noEmit` and `npm run build` in `apps/peti-kas`
    - _Requirements: 12.5, 12.6, 14.1, 14.4, 14.5, 31.3, 31.4_
  - [x] 12.2 Wire Ronda to the engine
    - Add `apps/ronda/src/engine.ts` and `src/useEngineSnapshot.ts` the same way as task 12.1
    - Add the count line `Handset A holds {n} patrol posts.` to `App.tsx`, where `n` is the number of `device-a` checkpoints in the snapshot
    - Run `npx tsc --noEmit` and `npm run build` in `apps/ronda`
    - _Requirements: 12.5, 12.6, 14.1, 14.4, 14.5, 31.3, 31.4_
  - [x]* 12.3 Add the engine boundary checks to `scripts/foundation-checks.test.mjs`
    - Core has `package.json`, `tsconfig.json`, `src/contracts.ts`, and `src/mock-engine.ts`, no `dependencies` field, and no React, React DOM, Vite, or Tailwind packages; `contracts.ts` has no imports
    - Each app's `src/engine.ts` exports `engine` typed `RevenantEngine`, and no other app file mentions `MockRevenantEngine`
    - Import-boundary scan of core and app sources against the import table in the design's Dependency rules, including that every bare specifier's package is declared in that workspace's `package.json`
    - Run `npm run build` before `npm run check:repo`, because the CSS check reads the rebuilt output
    - _Requirements: 8.4, 11.1, 11.2, 11.4, 11.5, 12.5, 12.6, 15.5, 31.2, 31.3, 31.4_

- [x] 13. Install dependencies, verify every workspace, and report
  - [x] 13.1 Run `npm install` at the repository root
    - Confirm `$LASTEXITCODE` is 0, that `package-lock.json` exists only at the root, and that `node_modules/@revenant/core` still links to `packages/revenant-core`
    - _Requirements: 32.1, 9.2, 9.3, 9.4_
  - [x] 13.2 Run the Type_Check in every workspace and build both apps
    - Run `npx tsc --noEmit` with the working directory set to `packages/revenant-core`, `apps/peti-kas`, and `apps/ronda` in turn, and confirm each exits 0 with no `error TS` output; then run `npm run typecheck` and `npm run build` at the root and confirm exit code 0
    - When the optional test files exist, also run `npm test` (core test files) and `npm run check:repo` (`scripts/foundation-checks.test.mjs`); when all of them exist, `npm run verify` runs all four steps
    - Fix any failure in the code that caused it and re-run the failed command until it passes
    - _Requirements: 10.6, 10.7, 12.3, 12.4, 32.2_
  - [x] 13.3 Run the type-error probe in every workspace
    - In each workspace, add `export const typecheckProbe: number = 'probe';` to one `src` file (for each app, also try `vite.config.ts`), run `npx tsc --noEmit` in that folder and `npm run typecheck` at the root, and confirm both exit non-zero
    - Remove every probe line, then re-run the Type_Check of each workspace and confirm it passes again
    - _Requirements: 32.3, 10.6_
  - [x] 13.4 Report the verification results and the created folder structure
    - In the final message, report the Type_Check result (exit code and error count) of each workspace, the results of `npm install`, the root typecheck, the build, the probe, and any test or repository-check runs
    - Show the created folder structure as a tree that leaves out `node_modules`, `dist`, and `.git`, and list the manual dev-server checks from the notes below for the user to run
    - _Requirements: 32.4_

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP. They are the type-level tests, Vitest example tests, property tests, test support modules, and repository checks. No required task depends on them.
- `npm test` needs at least one test file in `packages/revenant-core/test`, and `npm run check:repo` needs `scripts/foundation-checks.test.mjs`, so `npm run verify` passes only after those optional tasks are done. The checkpoints and task 13.2 run these commands only when their files exist.
- Several optional sub-tasks add to one shared file: tasks 1.4, 2.3, 4.5, and 12.3 to `scripts/foundation-checks.test.mjs`, and tasks 6.2, 7.2, and 10.2 to `test/contracts.types.ts`. The first one that runs creates the file and any shared helpers it needs, such as the WCAG contrast function.
- Property tests follow the design's Testing Strategy. They use fast-check inside Vitest, one test per property, and `{ numRuns: 100 }` or more. Each test starts with the tag comment `// Feature: revenant-foundation, Property N: <property title>`. They use an injected Time_Source and `delay` instead of real timers.
- Windows PowerShell 5.1 has no `&&`. Run each command on its own (set the working directory instead of using `cd`) and check `$LASTEXITCODE`. The npm script bodies use `&&` safely, because npm runs them in `cmd.exe`.
- Manual checks, not tasks, because they start long-running dev servers (design integration steps 4 to 6): `npm run dev:peti-kas` serves http://localhost:5173, and `npm run dev:ronda` serves http://localhost:5174. Under `npm run dev`, `/style-tile` and `/manifest.webmanifest` return 200 on both ports. After Ctrl+C, `Get-NetTCPConnection -State Listen -LocalPort 5173,5174 -ErrorAction SilentlyContinue` prints nothing. These cover Requirements 10.1, 10.2, 10.4, 13.1, 14.1, and 14.2 at runtime.
- Out of scope, so no task covers them: final app screens, `/style-tile` content, Yjs, IndexedDB, the Phase 4 sync engine, service workers, font files, and palette theme tokens.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "2.1", "2.2"] },
    { "id": 1, "tasks": ["1.4", "3.1", "3.2", "4.1", "4.2", "4.3"] },
    { "id": 2, "tasks": ["2.3", "4.4"] },
    { "id": 3, "tasks": ["4.5"] },
    { "id": 4, "tasks": ["5"] },
    { "id": 5, "tasks": ["6.1"] },
    { "id": 6, "tasks": ["6.2", "7.1", "8.2", "8.4"] },
    { "id": 7, "tasks": ["7.2", "7.3", "8.1", "8.3"] },
    { "id": 8, "tasks": ["7.4"] },
    { "id": 9, "tasks": ["7.5"] },
    { "id": 10, "tasks": ["9"] },
    { "id": 11, "tasks": ["10.1"] },
    { "id": 12, "tasks": ["10.2", "10.3", "10.4", "10.5"] },
    { "id": 13, "tasks": ["10.6", "10.7", "10.14", "10.15", "10.20"] },
    { "id": 14, "tasks": ["10.8", "10.16", "10.21"] },
    { "id": 15, "tasks": ["10.9", "10.17", "10.22"] },
    { "id": 16, "tasks": ["10.10", "10.18"] },
    { "id": 17, "tasks": ["10.11", "10.19"] },
    { "id": 18, "tasks": ["10.12"] },
    { "id": 19, "tasks": ["10.13"] },
    { "id": 20, "tasks": ["11"] },
    { "id": 21, "tasks": ["12.1", "12.2"] },
    { "id": 22, "tasks": ["12.3"] },
    { "id": 23, "tasks": ["13.1"] },
    { "id": 24, "tasks": ["13.2"] },
    { "id": 25, "tasks": ["13.3"] },
    { "id": 26, "tasks": ["13.4"] }
  ]
}
```
