# Requirements Document

## Introduction

Revenant is an entry for the Kiroween 2026 Hackathon, Skeleton Crew track ("Local-first apps that don't die when the signal dies"). Revenant consists of two offline-first apps built on one shared core package:

- **Peti Kas**: Offline Night-Market Cashbox.
- **Ronda**: Offline Neighborhood Night-Watch Log.

This specification covers only Phase 0 (repository foundation and Kiro steering) and Phase 1 (monorepo skeleton, UI-facing data contract, and in-memory mock engine). In this phase both apps are minimal placeholders that install, build, type-check, and can host the Phase 2 `/style-tile` route. The mock engine sits behind an interface that a Yjs + IndexedDB engine will implement in Phase 4 without changes to any UI screen.

### Scope

In scope (Phase 0 and Phase 1):

- Git repository, MIT `LICENSE`, and `.gitignore`.
- Kiro steering files `.kiro/steering/ui-craft.md` and `.kiro/steering/architecture.md`.
- npm workspaces monorepo with `packages/revenant-core`, `apps/peti-kas`, `apps/ronda`, and root scripts.
- Data contract at `packages/revenant-core/src/contracts.ts` and `MockRevenantEngine` at `packages/revenant-core/src/mock-engine.ts`.
- Dependency installation, `npx tsc --noEmit` verification in every workspace, and a summary of the created folder structure.

Out of scope (stated by the user):

- Final app screens for Peti Kas, Ronda, and the Ritual Stage.
- Content of the `/style-tile` route (Phase 2).
- Yjs (Phase 4).
- IndexedDB persistence (Phase 4).
- The real sync engine that replaces `MockRevenantEngine` (Phase 4).

Out of scope (accepted by the user):

- Service worker and offline caching of the app shell. Each app ships a PWA manifest only in this phase.

Out of scope (assumed, confirm or override):

- Font file loading and Tailwind theme tokens for the steering palette (expected to arrive with the Phase 2 style tile).

Environment detected on the development machine: Windows with PowerShell, Node.js v24.11.1, npm 11.2.0, git 2.47.1.

### Open Questions and Assumptions (Closed)

The user closed every item in this section. Items 1 to 11 keep their original numbers because criteria in this document and in the design cite them by number. Items 12 and 13 were added when the section was closed.

Resolved decisions (Open Questions 1 to 3):

1. **Merge policy literal naming.** Resolved: `lww-logical-clock-audit` is the canonical literal everywhere, in code and in both steering files. The `lww-logical-clock-with-audit` example from the requested architecture steering text is not used.
2. **Resurrecting ink on paper.** Resolved: `#92400E`. The user's original paper value `#B45309` measured 4.38:1 on the `#F4EFE6` paper surface (WCAG 2.x formula), below the user's own 4.5:1 rule, so the value was darkened to `#92400E` (6.19:1). The dark-surface value `#F59E0B` and every other semantic color are unchanged. Requirement 6.4 states the new value.
3. **LICENSE copyright holder.** Resolved: "Revenant contributors".

Accepted assumptions (Assumptions 4 to 10):

4. Edits count as concurrent (the requested "both peers edit while undead" case) when each Peer's edit of the same field is still a Pending_Op at merge time. This covers the case where only one Peer was severed, because the other Peer's edits could not be delivered either.
5. When both Peers concurrently set a field to the same value, no ConflictResolutionRecord is created, because the Conflict color is reserved for audit divergence.
6. When both concurrent edits carry the same logical clock, the `device-b` edit wins (the standard last-writer-wins order on the pair of logical clock and device id).
7. `LedgerEntry.amount` is a positive whole number of Indonesian Rupiah (IDR). The sign comes from `type`: a `'sale'` counts as positive and an `'expense'` as negative.
8. Package names are `@revenant/core`, `@revenant/peti-kas`, and `@revenant/ronda`.
9. The state subscription consists of `subscribe(listener)` and `getSnapshot()`, shaped for React `useSyncExternalStore`. Every command method returns a Promise so that the asynchronous Phase 4 engine fits the same interface.
10. `ConflictResolutionRecord.entityType` uses the literals `'ledger-entry' | 'patrol-checkpoint'`. The editable fields are `voided` and `noteOverride` on ledger entries, and `status` and `note` on patrol checkpoints.

Future consideration (not a requirement):

11. Bundle the three Google Fonts as local font files instead of fetching them from the Google Fonts CDN at runtime, so typography still renders when the signal dies. This stays a future consideration; no requirement in this specification covers it.

Added when this section was closed:

12. **ConflictResolutionRecord shape.** Resolved: `ConflictResolutionRecord` is a discriminated union keyed on `entityType`. A record with `entityType` `'ledger-entry'` allows the `field` values `voided` and `noteOverride`, and a record with `entityType` `'patrol-checkpoint'` allows `status` and `note`. Every variant carries every field listed in Requirement 18.1. Requirements 18.1 and 18.3 state this rule.
13. **PWA scope.** Accepted: each app ships a PWA manifest only, with no service worker in this phase.

## Glossary

- **Revenant**: The product described in this specification: the Peti_Kas_App and the Ronda_App built on Revenant_Core.
- **Revenant_Repo**: The git repository whose top-level directory is the workspace root.
- **Foundation_Setup**: The Phase 0 and Phase 1 implementation run that creates, installs, and verifies the files in this specification.
- **License_File**: The `LICENSE` file at the repository root.
- **Gitignore_File**: The `.gitignore` file at the repository root.
- **Steering_File**: A Markdown file under `.kiro/steering/` that Kiro loads as persistent project guidance.
- **UI_Craft_Steering**: The Steering_File at `.kiro/steering/ui-craft.md`.
- **Architecture_Steering**: The Steering_File at `.kiro/steering/architecture.md`.
- **Tactile_Field_Instrument**: The UI design direction in which every screen is styled as a physical field tool (ledger book, field radio, workbench) instead of a generic SaaS dashboard.
- **Ritual_Stage**: The Workbench Split View that shows two simulated handsets side by side with a central conduit for the Merge_Ritual. Defined in the UI_Craft_Steering only; no Ritual_Stage screen is built in this phase.
- **Paper_Surface**: The Peti Kas paper color `#F4EFE6`.
- **Dark_Surface**: The Ronda slate-iron color `#121417` or the Ritual_Stage workbench color `#0F1114`.
- **Semantic_State_Color**: The ink color assigned to one of the states Alive, Undead, Resurrecting, or Conflict, with one value for the Paper_Surface and one for Dark_Surfaces.
- **Root_Workspace**: The root `package.json` and the npm workspaces configuration it declares.
- **Workspace**: One npm workspace package: Revenant_Core, the Peti_Kas_App, or the Ronda_App.
- **Revenant_Core**: The TypeScript package at `packages/revenant-core` that holds shared local-first contracts, merge policies, and engines.
- **Peti_Kas_App**: The Vite + React + TypeScript + Tailwind CSS app at `apps/peti-kas` (Offline Night-Market Cashbox).
- **Ronda_App**: The Vite + React + TypeScript + Tailwind CSS app at `apps/ronda` (Offline Neighborhood Night-Watch Log).
- **Revenant_App**: Either the Peti_Kas_App or the Ronda_App. A criterion stated for the Revenant_App applies to each app separately.
- **Engine_Composition_Module**: The single source module in a Revenant_App that creates the app's engine instance.
- **PWA_Manifest**: A W3C Web App Manifest file served by a Revenant_App and linked from its `index.html`.
- **Style_Tile_Route**: The `/style-tile` URL path whose content Phase 2 will build.
- **Type_Check**: Running `npx tsc --noEmit` in a Workspace directory.
- **Data_Contract**: The file `packages/revenant-core/src/contracts.ts`, which defines the UI-facing types and the RevenantEngine interface.
- **RevenantEngine**: The TypeScript interface in the Data_Contract that every engine implementation satisfies.
- **Mock_Engine**: The `MockRevenantEngine` class in `packages/revenant-core/src/mock-engine.ts`, a fully in-memory implementation of RevenantEngine.
- **Merge_Policy_Declaration**: The exported Revenant_Core value that assigns a MergePolicy to every synced entity type and every editable field.
- **Conflict_Resolver**: The deterministic Revenant_Core rule set that picks the winning value of a Conflict and produces its ConflictResolutionRecord.
- **Peer**: One of the two simulated handsets, identified by the DevicePeerId `'device-a'` or `'device-b'`.
- **Replica**: One Peer's local copy of all Ledger_Entries and Patrol_Checkpoints.
- **Ledger_Entry**: A value of the Data_Contract type `LedgerEntry`; one cashbox sale or expense.
- **Patrol_Checkpoint**: A value of the Data_Contract type `PatrolCheckpoint`; one night-watch post.
- **Connection_Soul_State**: A Peer's connection state: `'alive'` (online), `'undead'` (offline, signal severed), or `'resurrecting'` (Merge_Ritual in progress). Conflict is an audit outcome and is not a Connection_Soul_State.
- **Command_Method**: Any of the RevenantEngine methods `severSignal`, `restoreSignal`, `triggerMergeRitual`, `appendLedgerEntry`, `editLedgerMeta`, `updateCheckpoint`, and `resetSampleData`.
- **Mutation**: A call to `appendLedgerEntry`, `editLedgerMeta`, or `updateCheckpoint`. A Mutation is accepted when the Mock_Engine applies the Mutation, and rejected when the Mock_Engine returns an error.
- **Logical_Clock**: A per-Peer non-negative integer counter that orders edits independently of wall-clock time.
- **Pending_Op**: An accepted Mutation of one Peer that has not yet been delivered to the other Peer's Replica.
- **In_Sync**: The condition in which both Peers are `alive` and both Peers have zero Pending_Ops.
- **Partitioned**: Any condition other than In_Sync.
- **Merge_Ritual**: The synchronization started by `triggerMergeRitual()` that delivers both Peers' Pending_Ops, resolves Conflicts, and leaves both Replicas identical.
- **Merge_Ritual_Duration**: The configurable number of milliseconds during which a Merge_Ritual reports both Peers as `resurrecting`.
- **Concurrent_Edit**: A pair of edits of the same field of the same entity, one by each Peer, where both edits are Pending_Ops when the Merge_Ritual applies its merge. For each Peer, only the edit with that Peer's highest logical clock for the field counts.
- **Conflict**: A Concurrent_Edit whose two values differ.
- **Conflict_Audit_Log**: The ordered list of ConflictResolutionRecords created since the Mock_Engine was constructed or last reset.
- **Seed_Data**: The fixed night-market ledger entries and night-watch checkpoints that the Mock_Engine loads at construction and on reset.
- **Engine_Snapshot**: The immutable state object returned by `getSnapshot()`.
- **Time_Source**: The function that supplies wall-clock timestamps to the Mock_Engine. The default is the system clock; tests can supply a fixed sequence.

## Requirements

### Requirement 1: Git Repository Initialization

**User Story:** As a hackathon developer, I want the workspace to be a git repository from the first step, so that all Revenant work is version-controlled.

#### Acceptance Criteria

1. IF the workspace root contains no git repository when the Foundation_Setup starts, THEN THE Foundation_Setup SHALL initialize a git repository at the workspace root by running `git init`.
2. IF the workspace root already contains a git repository when the Foundation_Setup starts, THEN THE Foundation_Setup SHALL keep the existing history and git configuration of that repository unchanged.

### Requirement 2: MIT License

**User Story:** As a hackathon developer, I want an MIT license at the repository root, so that judges and other developers know the terms for reusing the code.

#### Acceptance Criteria

1. THE Revenant_Repo SHALL contain the License_File at the repository root.
2. THE License_File SHALL contain the complete MIT License text, including the permission notice and the warranty disclaimer.
3. THE License_File SHALL contain a copyright line that states the year 2026 and the copyright holder name confirmed in Open Question 3.

### Requirement 3: Git Ignore Rules

**User Story:** As a hackathon developer, I want dependencies, build output, secrets, and other AI-tool folders ignored while Kiro files stay tracked, so that the repository holds source code plus the Kiro specs and steering.

#### Acceptance Criteria

1. THE Gitignore_File SHALL contain the ignore patterns `node_modules`, `dist`, `.vite`, `.env*`, `.DS_Store`, `.antigravity/`, `.gemini/`, and `.claude/`.
2. WHEN `git check-ignore` is run against `.kiro/steering/ui-craft.md`, `.kiro/steering/architecture.md`, and `.kiro/specs/revenant-foundation/requirements.md`, THE Revenant_Repo SHALL report each of these paths as not ignored.
3. WHEN `git check-ignore` is run against `node_modules/x`, `apps/peti-kas/dist/index.html`, `.vite/x`, `.env.local`, `.DS_Store`, `.antigravity/x`, `.gemini/x`, and `.claude/x`, THE Revenant_Repo SHALL report each of these paths as ignored.

### Requirement 4: UI Craft Steering: Direction and Prohibitions

**User Story:** As a hackathon developer, I want strict anti-slop UI rules loaded into every Kiro interaction from day one, so that every generated screen follows the Tactile Field Instrument direction.

#### Acceptance Criteria

1. THE Revenant_Repo SHALL contain the UI_Craft_Steering at `.kiro/steering/ui-craft.md`.
2. THE UI_Craft_Steering SHALL declare the front matter `inclusion: always`, so that Kiro includes the file in every interaction.
3. THE UI_Craft_Steering SHALL name the design direction "Tactile Field Instrument".
4. THE UI_Craft_Steering SHALL prohibit SaaS dashboard cards, generic gray boxes styled with `rounded-xl`, purple-green Halloween clichés, native OS emojis, and native `<select>` dropdowns.

### Requirement 5: UI Craft Steering: Surface Materials

**User Story:** As a designer-developer, I want the material, palette, and signature elements of each surface written down, so that Peti Kas, Ronda, and the Ritual Stage each look like a distinct physical tool.

#### Acceptance Criteria

1. THE UI_Craft_Steering SHALL describe Peti Kas (Offline Night-Market Cashbox) as warm aged thermal paper and a ruled ledger book, using paper color `#F4EFE6`, carbon ink color `#1C1917`, hairline ledger grids, `tabular-nums` monospace figures, and a heavy beveled calculator keypad.
2. THE UI_Craft_Steering SHALL describe Ronda (Offline Neighborhood Night-Watch Log) as a matte dark enamel field radio and patrol board, using slate-iron surface color `#121417`, etched aluminum labels, warm filament lantern indicators, and a telegraph patrol log.
3. THE UI_Craft_Steering SHALL describe the Ritual_Stage (Workbench Split View) as a dark charcoal workbench of color `#0F1114` that frames two clearly labeled simulated handsets side by side, joined by a brass/copper central conduit for the Merge_Ritual.

### Requirement 6: UI Craft Steering: Semantic State Colors

**User Story:** As a vendor or patrol volunteer, I want connection states shown in consistent, readable colors, so that I can tell online, offline, syncing, and conflict apart at a glance.

#### Acceptance Criteria

1. THE UI_Craft_Steering SHALL assign the Alive state (online) moss/emerald ink: `#1F6A43` on the Paper_Surface and `#52C48A` on Dark_Surfaces.
2. THE UI_Craft_Steering SHALL assign the Undead state (offline) cool slate/ash ink, `#3E4C59` on the Paper_Surface and `#94A3B8` on Dark_Surfaces, combined with a subtle grain texture.
3. THE UI_Craft_Steering SHALL state that the Undead state looks calm and normal and is never shown in red.
4. THE UI_Craft_Steering SHALL assign the Resurrecting state (syncing and Merge_Ritual) burnished copper/amber ink: `#92400E` on the Paper_Surface (see Open Question 2) and `#F59E0B` on Dark_Surfaces.
5. THE UI_Craft_Steering SHALL assign the Conflict state crimson ink: `#9F1239` on the Paper_Surface and `#FB7185` on Dark_Surfaces.
6. THE UI_Craft_Steering SHALL restrict Conflict styling to audit divergence.
7. THE UI_Craft_Steering SHALL require every Semantic_State_Color to reach a WCAG AA contrast ratio of at least 4.5:1 against each surface on which the color is used.
8. THE UI_Craft_Steering SHALL list the measured contrast ratio of every Semantic_State_Color against the Paper_Surface, `#121417`, and `#0F1114`.

### Requirement 7: UI Craft Steering: Typography and Touch Targets

**User Story:** As a vendor working with one hand at a busy stall, I want legible free fonts and large touch targets, so that I can read figures and hit keys without mistakes.

#### Acceptance Criteria

1. THE UI_Craft_Steering SHALL restrict typefaces to the free Google Fonts `IBM Plex Mono`, `Newsreader`, and `Space Grotesk`.
2. THE UI_Craft_Steering SHALL require numeric figures set in `IBM Plex Mono` to use `tabular-nums`.
3. THE UI_Craft_Steering SHALL require every interactive element to have a touch target of at least 44×44 CSS pixels.

### Requirement 8: Architecture Steering

**User Story:** As a hackathon developer, I want the architecture rules loaded into every Kiro interaction, so that shared local-first logic stays in the core package and both apps stay thin.

#### Acceptance Criteria

1. THE Revenant_Repo SHALL contain the Architecture_Steering at `.kiro/steering/architecture.md`.
2. THE Architecture_Steering SHALL declare the front matter `inclusion: always`.
3. THE Architecture_Steering SHALL state a strict separation between `packages/revenant-core` (shared local-first contracts, conflict policies, and engines) and the two apps `apps/peti-kas` and `apps/ronda`.
4. THE Architecture_Steering SHALL state the allowed import direction: apps import from `packages/revenant-core`, `packages/revenant-core` imports from no app, and each app imports from no other app.
5. THE Architecture_Steering SHALL require every synced entity to declare an explicit merge policy, citing the canonical policy values `append-only` and `lww-logical-clock-audit` (see Open Question 1).
6. THE Architecture_Steering SHALL prohibit paid or external AI APIs in the runtime of every Workspace.

### Requirement 9: Root npm Workspace

**User Story:** As a developer, I want one npm workspace at the repository root, so that a single install links the core package into both apps.

#### Acceptance Criteria

1. THE Root_Workspace SHALL declare `"private": true` and the workspaces `packages/*` and `apps/*` in the root `package.json`.
2. WHEN `npm install` is run at the repository root, THE Root_Workspace SHALL install the dependencies of every Workspace and exit with code 0.
3. WHEN `npm install` completes, THE Root_Workspace SHALL hold exactly one `package-lock.json` file, located at the repository root.
4. WHEN `npm install` completes, THE Root_Workspace SHALL resolve the Revenant_Core package name from each Revenant_App to the `packages/revenant-core` directory through a workspace link.

### Requirement 10: Root Developer Scripts

**User Story:** As a developer on Windows, I want short root scripts to run, build, and type-check the apps, so that I can run both dev servers cleanly and open `/style-tile` in Phase 2.

#### Acceptance Criteria

1. THE Root_Workspace SHALL provide one root script that starts only the Peti_Kas_App dev server and one root script that starts only the Ronda_App dev server.
2. THE Root_Workspace SHALL provide a root `dev` script that starts the Peti_Kas_App dev server and the Ronda_App dev server at the same time.
3. THE Root_Workspace SHALL run the Peti_Kas_App dev server and the Ronda_App dev server on two distinct, fixed ports declared in each app's Vite configuration.
4. WHEN the developer stops the root `dev` script with Ctrl+C, THE Root_Workspace SHALL stop both dev servers and release both ports.
5. THE Root_Workspace SHALL run every root script in Windows PowerShell and in POSIX shells with the same command.
6. THE Root_Workspace SHALL provide a root `typecheck` script that runs the Type_Check in every Workspace and exits with a non-zero code when any Workspace reports a type error.
7. THE Root_Workspace SHALL provide a root `build` script that runs the build script of every Workspace that defines one.

### Requirement 11: Revenant Core Package

**User Story:** As a developer, I want a framework-agnostic core package that exports the contracts, merge policies, and mock engine, so that both apps share one local-first foundation.

#### Acceptance Criteria

1. THE Revenant_Core SHALL be a TypeScript package located at `packages/revenant-core`.
2. THE Revenant_Core SHALL keep the Data_Contract in `packages/revenant-core/src/contracts.ts` and the Mock_Engine in `packages/revenant-core/src/mock-engine.ts`.
3. THE Revenant_Core SHALL export from its package entry point every type in the Data_Contract, the Merge_Policy_Declaration, the Conflict_Resolver, and the `MockRevenantEngine` class.
4. THE Revenant_Core SHALL have zero runtime dependencies on React, React DOM, Vite, or Tailwind CSS.
5. THE Revenant_Core SHALL import only from its own source files and its declared dependencies.
6. THE Revenant_Core SHALL run all exported runtime code in Node.js without DOM globals.

### Requirement 12: App Skeletons

**User Story:** As a developer, I want Peti Kas and Ronda scaffolded as Vite + React + TypeScript + Tailwind CSS apps, so that Phase 2 can start on styling without setup work.

#### Acceptance Criteria

1. THE Revenant_Repo SHALL contain the Peti_Kas_App at `apps/peti-kas` and the Ronda_App at `apps/ronda`.
2. THE Revenant_App SHALL use Vite as its dev server and bundler, React as its UI library, TypeScript for every source file, and Tailwind CSS for styling.
3. WHEN `npm run build` is run in a Revenant_App directory, THE Revenant_App SHALL write a production bundle to that app's `dist` directory and exit with code 0.
4. WHEN a Revenant_App is built, THE Revenant_App SHALL include in its CSS output every Tailwind utility class used in its source files.
5. THE Revenant_App SHALL import Revenant_Core through the Revenant_Core package name.
6. THE Revenant_App SHALL import only from its own source files, Revenant_Core, and its declared dependencies.

### Requirement 13: PWA-Ready Manifests

**User Story:** As a vendor or patrol volunteer, I want each app to be installable on a phone home screen, so that the app launches like a dedicated tool.

#### Acceptance Criteria

1. THE Revenant_App SHALL serve a PWA_Manifest and reference the PWA_Manifest from its `index.html` with a `<link rel="manifest">` element.
2. THE PWA_Manifest SHALL be valid JSON that defines `name`, `short_name`, `start_url`, `display` with the value `standalone`, `background_color`, `theme_color`, and `icons`.
3. THE Peti_Kas_App PWA_Manifest SHALL set `name` to "Peti Kas — Offline Night-Market Cashbox", `short_name` to "Peti Kas", and both `background_color` and `theme_color` to `#F4EFE6`.
4. THE Ronda_App PWA_Manifest SHALL set `name` to "Ronda — Offline Neighborhood Night-Watch Log", `short_name` to "Ronda", and both `background_color` and `theme_color` to `#121417`.
5. THE PWA_Manifest SHALL list icons with the sizes 192×192 and 512×512 whose files exist in the app's `public` directory.

### Requirement 14: Placeholder Shell and Style Tile Readiness

**User Story:** As a developer, I want each app to render a minimal placeholder that already follows the steering rules, so that the skeleton runs end to end and Phase 2 can add `/style-tile` without dev-server changes.

#### Acceptance Criteria

1. WHEN a Revenant_App is opened at its root path, THE Revenant_App SHALL render a placeholder that shows the app name ("Peti Kas" or "Ronda") and the app subtitle ("Offline Night-Market Cashbox" or "Offline Neighborhood Night-Watch Log").
2. WHEN the dev server of a Revenant_App receives a request for the Style_Tile_Route, THE Revenant_App SHALL respond with HTTP status 200 and the app's HTML shell.
3. THE Revenant_App SHALL render the placeholder on its base surface color: `#F4EFE6` for the Peti_Kas_App and `#121417` for the Ronda_App.
4. THE Revenant_App SHALL render placeholder text with a contrast ratio of at least 4.5:1 against its base surface color.
5. THE Revenant_App SHALL contain zero native OS emoji characters, zero native `<select>` elements, and zero `rounded-xl` classes in its source files.

### Requirement 15: Data Contract: State, Peer, Policy, and Status Unions

**User Story:** As a UI developer, I want exact string unions for connection states, peers, merge policies, and checkpoint statuses, so that screens can switch on them exhaustively and the compiler catches typos.

#### Acceptance Criteria

1. THE Data_Contract SHALL export the type `ConnectionSoulState` defined as exactly `'alive' | 'undead' | 'resurrecting'`.
2. THE Data_Contract SHALL export the type `DevicePeerId` defined as exactly `'device-a' | 'device-b'`.
3. THE Data_Contract SHALL export the type `MergePolicy` defined as exactly `'append-only' | 'lww-logical-clock-audit'`.
4. THE Data_Contract SHALL export the type `CheckpointStatus` defined as exactly `'unvisited' | 'clear' | 'alert'`.
5. THE Data_Contract SHALL depend only on TypeScript built-in types and other files in `packages/revenant-core/src`.

### Requirement 16: Data Contract: LedgerEntry

**User Story:** As the Peti Kas UI, I want a ledger entry type whose amounts are append-only and whose note and void flag are editable, so that cash totals converge while note and void edits can raise explainable conflicts.

#### Acceptance Criteria

1. THE Data_Contract SHALL export the interface `LedgerEntry` with the fields `id`, `amount`, `type`, `note`, `deviceId`, `logicalClock`, `createdAt`, `voided`, and `noteOverride`.
2. THE Data_Contract SHALL type `LedgerEntry.type` as exactly `'sale' | 'expense'` and `LedgerEntry.deviceId` as `DevicePeerId`.
3. THE Data_Contract SHALL type `LedgerEntry.amount` and `LedgerEntry.logicalClock` as numbers, `LedgerEntry.voided` as a required `boolean`, and `LedgerEntry.noteOverride` as an optional `string`.
4. THE Data_Contract SHALL document `LedgerEntry.amount` as a positive whole number of Rupiah (see Assumption 7) and `LedgerEntry.logicalClock` as the Logical_Clock value at creation.
5. THE Data_Contract SHALL type the `input` parameter of `appendLedgerEntry` to accept only `amount`, `type`, and `note`.
6. THE Data_Contract SHALL type the `patch` parameter of `editLedgerMeta` to accept only an optional `voided` and an optional `noteOverride`.

### Requirement 17: Data Contract: PatrolCheckpoint

**User Story:** As the Ronda UI, I want a patrol checkpoint type with an editable status and note, so that guards can log each post while offline.

#### Acceptance Criteria

1. THE Data_Contract SHALL export the interface `PatrolCheckpoint` with the fields `id`, `postName`, `status`, `note`, `deviceId`, `logicalClock`, and `updatedAt`.
2. THE Data_Contract SHALL type `PatrolCheckpoint.status` as `CheckpointStatus` and `PatrolCheckpoint.deviceId` as `DevicePeerId`.
3. THE Data_Contract SHALL document `PatrolCheckpoint.deviceId`, `PatrolCheckpoint.logicalClock`, and `PatrolCheckpoint.updatedAt` as describing the latest applied edit of the checkpoint.
4. THE Data_Contract SHALL type the `patch` parameter of `updateCheckpoint` to accept only an optional `status` and an optional `note`.

### Requirement 18: Data Contract: ConflictResolutionRecord

**User Story:** As a judge watching the Merge Ritual, I want every resolved conflict recorded with both values, both clocks, the winner, and the reason, so that each merge decision can be explained.

#### Acceptance Criteria

1. THE Data_Contract SHALL export the type `ConflictResolutionRecord` as a discriminated union keyed on `entityType`, in which every variant has the fields `id`, `entityType`, `entityId`, `field`, `valueA`, `valueB`, `clockA`, `clockB`, `winnerDevice`, `winningValue`, `policy`, `reason`, and `resolvedAt`.
2. THE Data_Contract SHALL type `ConflictResolutionRecord.entityType` as exactly `'ledger-entry' | 'patrol-checkpoint'` (see Assumption 10).
3. THE Data_Contract SHALL type each `ConflictResolutionRecord` variant so that `field` accepts only the editable fields of the variant's `entityType`: `'voided'` or `'noteOverride'` when `entityType` is `'ledger-entry'`, and `'status'` or `'note'` when `entityType` is `'patrol-checkpoint'`.
4. THE Data_Contract SHALL type `winnerDevice` as `DevicePeerId`, `policy` as `MergePolicy`, and `clockA` and `clockB` as numbers.
5. THE Data_Contract SHALL document that `valueA` and `clockA` describe the `device-a` edit and that `valueB` and `clockB` describe the `device-b` edit.

### Requirement 19: RevenantEngine Interface

**User Story:** As a UI developer, I want one engine interface for state, signal control, mutations, and audit, so that every screen uses the same API whether the engine is the mock or the Phase 4 engine.

#### Acceptance Criteria

1. THE Data_Contract SHALL export the interface `RevenantEngine` declaring the methods `subscribe(listener)`, `getSnapshot()`, `severSignal(peer)`, `restoreSignal(peer)`, `triggerMergeRitual()`, `appendLedgerEntry(peer, input)`, `editLedgerMeta(peer, entryId, patch)`, `updateCheckpoint(peer, postId, patch)`, `getPendingOpsCount(peer)`, `getConflictAuditLog()`, and `resetSampleData()`.
2. THE RevenantEngine interface SHALL declare `subscribe(listener)` to register the listener and return a function that removes that listener.
3. THE RevenantEngine interface SHALL declare `getSnapshot()`, `getPendingOpsCount(peer)`, and `getConflictAuditLog()` as synchronous methods.
4. THE RevenantEngine interface SHALL declare every Command_Method with a Promise return type.
5. THE RevenantEngine interface SHALL type every `peer` parameter as `DevicePeerId`.
6. THE Data_Contract SHALL define the Engine_Snapshot type to contain, for each Peer, the Connection_Soul_State, the Replica's Ledger_Entries, the Replica's Patrol_Checkpoints, the Pending_Op count, and the Logical_Clock value.
7. THE Data_Contract SHALL define the Engine_Snapshot type to contain the Conflict_Audit_Log and a flag that states whether a Merge_Ritual is in progress.

### Requirement 20: Merge Policy Declaration

**User Story:** As a core developer, I want every synced entity and editable field to declare its merge policy in one place, so that merge behavior is explicit and every engine follows the same rules.

#### Acceptance Criteria

1. THE Merge_Policy_Declaration SHALL assign a MergePolicy to the Ledger_Entry entity type and to the Patrol_Checkpoint entity type.
2. THE Merge_Policy_Declaration SHALL assign `append-only` to Ledger_Entry records, covering the fields `id`, `amount`, `type`, `note`, `deviceId`, `logicalClock`, and `createdAt`.
3. THE Merge_Policy_Declaration SHALL assign `lww-logical-clock-audit` to the Ledger_Entry fields `voided` and `noteOverride`.
4. THE Merge_Policy_Declaration SHALL assign `lww-logical-clock-audit` to the Patrol_Checkpoint fields `status` and `note`.
5. WHEN an entity type or editable field is added to the Data_Contract without a MergePolicy in the Merge_Policy_Declaration, THE Type_Check of Revenant_Core SHALL report a type error.

### Requirement 21: Mock Engine: Seed Data and Reset

**User Story:** As a demo presenter, I want both handsets to start with realistic night-market and night-watch data and to return to it on reset, so that every demo run starts from the same scene.

#### Acceptance Criteria

1. WHEN a Mock_Engine is constructed, THE Mock_Engine SHALL load the Seed_Data into both Replicas, set both Peers to `alive`, set both Pending_Op counts to 0, and start with an empty Conflict_Audit_Log.
2. THE Seed_Data SHALL contain at least 8 Ledger_Entries describing night-market cashbox transactions, including at least one entry of type `'sale'` and at least one entry of type `'expense'`.
3. THE Seed_Data SHALL give every seeded Ledger_Entry a positive whole-Rupiah `amount` and a non-empty `note`, with both Peers appearing as `deviceId` values.
4. THE Seed_Data SHALL contain at least 5 Patrol_Checkpoints describing neighborhood night-watch posts, with unique `postName` values and each CheckpointStatus value present at least once.
5. THE Seed_Data SHALL use fixed `id`, `logicalClock`, `createdAt`, and `updatedAt` values.
6. WHEN `resetSampleData()` completes, THE Mock_Engine SHALL hold an Engine_Snapshot deep-equal to the Engine_Snapshot of a newly constructed Mock_Engine with the same configuration.
7. IF `resetSampleData()` is invoked while a Merge_Ritual is in progress, THEN THE Mock_Engine SHALL reject the call with a descriptive error and leave all state unchanged.

### Requirement 22: Mock Engine: State Subscription and Snapshots

**User Story:** As a UI developer, I want stable snapshots and change notifications, so that React screens re-render exactly when engine state changes.

#### Acceptance Criteria

1. WHEN the Mock_Engine state changes, THE Mock_Engine SHALL notify every subscribed listener once for that change.
2. WHEN the function returned by `subscribe(listener)` is called, THE Mock_Engine SHALL stop notifying that listener.
3. WHILE no state change occurs between two `getSnapshot()` calls, THE Mock_Engine SHALL return the same object reference from both calls.
4. WHEN a state change occurs, THE Mock_Engine SHALL return a new object reference from the next `getSnapshot()` call.
5. IF a consumer modifies an object or array returned by `getSnapshot()` or `getConflictAuditLog()`, THEN THE Mock_Engine SHALL keep its internal state unchanged.
6. THE Mock_Engine SHALL order the Ledger_Entries and Patrol_Checkpoints of each Replica in the Engine_Snapshot by a rule based only on entity field values, so that two Replicas with identical contents produce identical lists.
7. IF a Command_Method call is rejected, THEN THE Mock_Engine SHALL keep the current Engine_Snapshot reference and send no notification.
8. THE Mock_Engine SHALL report in the Engine_Snapshot the same Pending_Op count for each Peer that `getPendingOpsCount(peer)` returns.

### Requirement 23: Mock Engine: Signal Control and Connection Soul States

**User Story:** As a demo presenter, I want to sever and restore each handset's signal, so that I can show the apps working offline and coming back.

#### Acceptance Criteria

1. WHEN `severSignal(peer)` is invoked for an `alive` Peer, THE Mock_Engine SHALL set that Peer's Connection_Soul_State to `undead`.
2. WHEN `restoreSignal(peer)` is invoked for an `undead` Peer, THE Mock_Engine SHALL set that Peer's Connection_Soul_State to `alive` and keep that Peer's Pending_Ops queued for the next Merge_Ritual.
3. WHEN `severSignal(peer)` is invoked for an `undead` Peer, THE Mock_Engine SHALL complete the call without changing any state.
4. WHEN `restoreSignal(peer)` is invoked for an `alive` Peer, THE Mock_Engine SHALL complete the call without changing any state.
5. IF `severSignal(peer)` or `restoreSignal(peer)` is invoked while a Merge_Ritual is in progress, THEN THE Mock_Engine SHALL reject the call with a descriptive error and leave all state unchanged.
6. IF a Command_Method receives a `peer` value other than `'device-a'` or `'device-b'`, THEN THE Mock_Engine SHALL reject the call with a descriptive error and leave all state unchanged.

### Requirement 24: Mock Engine: Logical Clocks

**User Story:** As a core developer, I want deterministic logical clocks, so that edit order and conflict winners never depend on device wall-clock time.

#### Acceptance Criteria

1. WHEN a Mutation is accepted, THE Mock_Engine SHALL increase the acting Peer's Logical_Clock by exactly 1 and stamp the Mutation with the new value.
2. WHILE the Peers are In_Sync, THE Mock_Engine SHALL set the receiving Peer's Logical_Clock to the greater of its current value and the delivered Mutation's clock.
3. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL set both Peers' Logical_Clocks to the greater of the two Logical_Clock values held before the merge.
4. THE Mock_Engine SHALL keep each Peer's Logical_Clock greater than or equal to the `logicalClock` of every entity in that Peer's Replica.
5. IF a Mutation is rejected, THEN THE Mock_Engine SHALL leave both Logical_Clocks unchanged.
6. THE Mock_Engine SHALL compute every Logical_Clock value from the sequence of accepted operations alone, independent of the Time_Source.

### Requirement 25: Mock Engine: Append-Only Ledger

**User Story:** As a stall owner, I want every sale and expense recorded on whichever handset I use, so that no cash movement is lost when the signal dies.

#### Acceptance Criteria

1. WHEN `appendLedgerEntry(peer, input)` receives a valid input, THE Mock_Engine SHALL add to that Peer's Replica a Ledger_Entry with the input `amount`, `type`, and `note`, `deviceId` set to the Peer, `logicalClock` set to the Peer's new Logical_Clock, `createdAt` taken from the Time_Source, `voided` set to false, and no `noteOverride`.
2. WHEN `appendLedgerEntry` adds a Ledger_Entry, THE Mock_Engine SHALL resolve the call with the created Ledger_Entry.
3. THE Mock_Engine SHALL give every Ledger_Entry an `id` that is unique across both Replicas.
4. IF `appendLedgerEntry` receives an `amount` that is not a positive safe integer, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names the `amount` field and leave all state unchanged.
5. IF `appendLedgerEntry` receives a `type` other than `'sale'` or `'expense'`, or a `note` that is not a string, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names the invalid field and leave all state unchanged.
6. THE Mock_Engine SHALL keep the `id`, `amount`, `type`, `note`, `deviceId`, `logicalClock`, and `createdAt` of every Ledger_Entry equal to their values at creation.
7. THE Mock_Engine SHALL keep every Ledger_Entry in every Replica that holds the entry until `resetSampleData()` runs.

### Requirement 26: Mock Engine: Ledger Meta Edits and Checkpoint Updates

**User Story:** As a cashier or guard, I want to void entries, correct ledger notes, and update checkpoint status and notes offline, so that the log stays accurate during a signal outage.

#### Acceptance Criteria

1. WHEN `editLedgerMeta(peer, entryId, patch)` receives a valid patch for an entry in that Peer's Replica, THE Mock_Engine SHALL apply the patched `voided` and `noteOverride` values to that Peer's copy of the entry and resolve the call with the updated Ledger_Entry.
2. WHEN `updateCheckpoint(peer, postId, patch)` receives a valid patch for a checkpoint in that Peer's Replica, THE Mock_Engine SHALL apply the patched `status` and `note` values, set `deviceId` to the Peer, set `logicalClock` to the Peer's new Logical_Clock, set `updatedAt` from the Time_Source, and resolve the call with the updated Patrol_Checkpoint.
3. IF `editLedgerMeta` receives an `entryId` that is absent from the acting Peer's Replica, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names the `entryId` and leave all state unchanged.
4. IF `updateCheckpoint` receives a `postId` that is absent from the acting Peer's Replica, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names the `postId` and leave all state unchanged.
5. IF a patch contains no editable field, THEN THE Mock_Engine SHALL reject the call with a descriptive error and leave all state unchanged.
6. IF a patch contains a value of the wrong type or a `status` outside CheckpointStatus, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names the invalid field and leave all state unchanged.

### Requirement 27: Mock Engine: Pending Ops and Live Delivery

**User Story:** As a demo presenter, I want each handset to show how many changes are waiting to sync, so that the audience sees offline work piling up and then resurrecting.

#### Acceptance Criteria

1. WHILE the Peers are In_Sync, THE Mock_Engine SHALL apply each accepted Mutation to both Replicas immediately and keep both Pending_Op counts at 0.
2. WHILE the Peers are Partitioned, THE Mock_Engine SHALL apply each accepted Mutation only to the acting Peer's Replica and record the Mutation as a Pending_Op of the acting Peer.
3. WHEN `getPendingOpsCount(peer)` is called, THE Mock_Engine SHALL return the number of that Peer's accepted Mutations that have not been delivered to the other Peer.
4. THE Mock_Engine SHALL count each accepted Mutation as exactly one Pending_Op, regardless of the number of fields in its patch.
5. IF a Mutation is rejected, THEN THE Mock_Engine SHALL leave both Pending_Op counts unchanged.
6. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL report 0 Pending_Ops for both Peers.

### Requirement 28: Mock Engine: Merge Ritual

**User Story:** As a demo presenter, I want one Merge Ritual action that visibly reunites both handsets, so that the audience sees divergent offline data converge.

#### Acceptance Criteria

1. WHEN `triggerMergeRitual()` is invoked while both Peers are `alive`, THE Mock_Engine SHALL set both Peers to `resurrecting` and notify subscribers before delivering any Pending_Op.
2. WHILE a Merge_Ritual is in progress, THE Mock_Engine SHALL report both Peers as `resurrecting` and report the Merge_Ritual as in progress in the Engine_Snapshot.
3. WHEN the Merge_Ritual_Duration elapses, THE Mock_Engine SHALL deliver every Pending_Op of each Peer to the other Replica, resolve every Conflict through the Conflict_Resolver, clear both Pending_Op queues, set both Peers to `alive`, and notify subscribers.
4. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL hold deep-equal Ledger_Entry lists and deep-equal Patrol_Checkpoint lists in both Replicas.
5. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL hold in each Replica exactly one Ledger_Entry for each `id` present in either Replica before the Merge_Ritual, with `amount` and `type` unchanged.
6. WHEN a Merge_Ritual applies edits to a Patrol_Checkpoint, THE Mock_Engine SHALL set the checkpoint's `deviceId`, `logicalClock`, and `updatedAt` from the applied edit with the highest logical clock, using the tie-break rule of Requirement 29.
7. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL resolve the `triggerMergeRitual()` call with a summary that states the number of Pending_Ops merged from each Peer and lists the ConflictResolutionRecords created by that Merge_Ritual.
8. WHEN a Merge_Ritual completes after delivering 0 Pending_Ops from both Peers, THE Mock_Engine SHALL leave the data of both Replicas unchanged and add no ConflictResolutionRecord.
9. IF `triggerMergeRitual()` is invoked while either Peer is `undead`, THEN THE Mock_Engine SHALL reject the call with a descriptive error that names each `undead` Peer and leave all state unchanged.
10. IF `triggerMergeRitual()` is invoked while a Merge_Ritual is in progress, THEN THE Mock_Engine SHALL return the result of the Merge_Ritual in progress without starting a second merge.
11. WHILE a Merge_Ritual is in progress, THE Mock_Engine SHALL accept Mutations from either Peer as Pending_Ops and deliver those Pending_Ops in the merge of that Merge_Ritual.
12. THE Mock_Engine SHALL accept a configurable Merge_Ritual_Duration in milliseconds, including the value 0.

### Requirement 29: Conflict Resolver: Last-Writer-Wins by Logical Clock with Audit

**User Story:** As a judge, I want conflicting offline edits resolved by a fixed rule and logged with a reason, so that the outcome of every merge is predictable and explainable.

#### Acceptance Criteria

1. WHEN a Merge_Ritual finds a Conflict, THE Conflict_Resolver SHALL choose the value of the edit with the higher logical clock.
2. IF both edits of a Conflict carry equal logical clocks, THEN THE Conflict_Resolver SHALL choose the value of the `device-b` edit (see Assumption 6).
3. WHEN the Conflict_Resolver resolves a Conflict, THE Mock_Engine SHALL append exactly one ConflictResolutionRecord for that entity and field to the Conflict_Audit_Log.
4. WHEN the Mock_Engine creates a ConflictResolutionRecord, THE Mock_Engine SHALL set `valueA` and `clockA` from the `device-a` edit, `valueB` and `clockB` from the `device-b` edit, `winnerDevice` and `winningValue` from the chosen edit, `policy` from the Merge_Policy_Declaration entry of the field, and `resolvedAt` from the Time_Source.
5. THE Conflict_Resolver SHALL write a `reason` that states both logical clock values, the winning Peer, and whether the tie-break rule decided the outcome.
6. WHEN a Merge_Ritual completes, THE Mock_Engine SHALL hold the `winningValue` of every resolved Conflict in the conflicted field of both Replicas.
7. IF the Pending_Op edits of the two Peers target different fields, different entities, or a field edited by only one Peer, THEN THE Mock_Engine SHALL merge the edits without creating a ConflictResolutionRecord.
8. IF both edits of a Concurrent_Edit carry equal values, THEN THE Mock_Engine SHALL apply that value without creating a ConflictResolutionRecord (see Assumption 5).
9. WHILE the Peers are In_Sync, THE Mock_Engine SHALL apply every edit without creating a ConflictResolutionRecord.
10. THE Conflict_Resolver SHALL produce the same winning value and the same ConflictResolutionRecord content regardless of the order in which the two Peers' edits are supplied.
11. THE Mock_Engine SHALL create ConflictResolutionRecords only for fields that the Merge_Policy_Declaration assigns `lww-logical-clock-audit`.
12. WHEN `getConflictAuditLog()` is called, THE Mock_Engine SHALL return every ConflictResolutionRecord created since construction or the last reset, in creation order.
13. THE Mock_Engine SHALL give every ConflictResolutionRecord an `id` that is unique within the Conflict_Audit_Log.

### Requirement 30: Mock Engine: Determinism

**User Story:** As a core developer, I want the mock engine to produce identical results for identical inputs, so that tests and demo rehearsals are repeatable.

#### Acceptance Criteria

1. WHEN two Mock_Engine instances constructed with the same configuration and the same Time_Source receive the same sequence of Command_Method calls, THE Mock_Engine instances SHALL hold deep-equal Engine_Snapshots after every call.
2. THE Mock_Engine SHALL take every wall-clock timestamp from the Time_Source supplied in its configuration, defaulting to the system clock.
3. THE Mock_Engine SHALL derive every generated `id` from the sequence of accepted operations.

### Requirement 31: Engine Replaceability

**User Story:** As a developer planning Phase 4, I want the apps to depend only on the RevenantEngine interface, so that a Yjs + IndexedDB engine can replace the mock without changing a single UI screen.

#### Acceptance Criteria

1. THE Mock_Engine SHALL implement the RevenantEngine interface, as confirmed by the Type_Check of Revenant_Core.
2. THE Data_Contract SHALL define the RevenantEngine interface and the Engine_Snapshot type without any type that is specific to the Mock_Engine.
3. THE Revenant_App SHALL create its engine instance in exactly one Engine_Composition_Module, which exports the instance typed as RevenantEngine.
4. THE Revenant_App SHALL reference `MockRevenantEngine` only inside its Engine_Composition_Module.
5. THE Revenant_Core SHALL export the Conflict_Resolver and the Merge_Policy_Declaration as values separate from the Mock_Engine, so that a Phase 4 engine can apply the same rules.
6. THE Root_Workspace SHALL contain zero Yjs packages and zero IndexedDB libraries among the dependencies of every Workspace in Phase 1.

### Requirement 32: Installation and Verification

**User Story:** As a hackathon developer, I want dependencies installed and every workspace type-checked before Phase 1 is called done, so that Phase 2 starts from a clean build.

#### Acceptance Criteria

1. WHEN the Foundation_Setup finishes creating files, THE Foundation_Setup SHALL run `npm install` at the repository root and confirm exit code 0.
2. WHEN the Type_Check runs in any Workspace, THE Type_Check SHALL check every `.ts` and `.tsx` file of that Workspace, including Vite configuration files, and report zero errors.
3. IF a type error is introduced into any `.ts` or `.tsx` file of a Workspace, THEN THE Type_Check of that Workspace SHALL exit with a non-zero code.
4. WHEN the Foundation_Setup completes, THE Foundation_Setup SHALL report the Type_Check result of every Workspace and the created folder structure.
