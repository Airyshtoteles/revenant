---
inclusion: always
---

# Revenant Architecture

Revenant is two offline-first apps, Peti Kas and Ronda, built on one shared core package.

## Packages

- Keep a strict separation between `packages/revenant-core` and the two apps, `apps/peti-kas` and `apps/ronda`.
- `packages/revenant-core` (`@revenant/core`) holds the shared local-first contracts, conflict policies, and engines. It is framework-agnostic TypeScript: no React, React DOM, Vite, or Tailwind CSS, and no runtime dependencies (its `package.json` has no `dependencies` field).
- `apps/peti-kas` (`@revenant/peti-kas`) and `apps/ronda` (`@revenant/ronda`) hold UI only (screens, components, hooks, styles) and stay thin.
- Local-first logic (validation, logical clocks, sync, merge, conflict resolution, ordering, seed data) belongs in core, never in an app.

## Import direction

- Apps import from `packages/revenant-core` only through its package entry, `@revenant/core`.
- `packages/revenant-core` imports from no app.
- Each app imports from no other app: `apps/peti-kas` and `apps/ronda` never import from each other.
- Never import core files by relative path or package subpath. Core's `exports` map exposes only the package entry, so `@revenant/core/src/mock-engine` does not resolve. To give apps something new, export it from `packages/revenant-core/src/index.ts`.
- Import a package only if that workspace's `package.json` declares it.

| Importing code | May import | Must not import |
|---|---|---|
| `packages/revenant-core/src/**` | its own files; ECMAScript built-ins | any app; React, React DOM, Vite, Tailwind CSS; DOM-only or Node-only APIs |
| `packages/revenant-core/test/**`, `vitest.config.ts` | core `src`; `vitest`, `vitest/config`, `fast-check` | any app |
| `apps/<app>/src/**` | its own files; `@revenant/core` (package entry only); `react`, `react/*`, `react-dom/*` | the other app; core files by relative path or package subpath; `node:*` modules |
| `apps/<app>/vite.config.ts` | `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite` | app source files |

Core and app type checks include Node types for config files and tests, so `tsc` does not flag Node-only APIs. Use none of them (`node:*`, `process`, `Buffer`) in `packages/revenant-core/src/**` or `apps/<app>/src/**`.

## Engine boundary

- Apps see the engine only as `RevenantEngine`, the interface in `packages/revenant-core/src/contracts.ts`. That file holds types only, imports nothing, and names no type specific to one engine (`MockEngineConfig` lives in `mock-engine.ts`).
- `apps/<app>/src/engine.ts` is each app's only Engine_Composition_Module: the one module that creates the engine and exports it as `engine`, typed `RevenantEngine`. It is the only app file that names a concrete engine such as `MockRevenantEngine`.
- UI reads state only through `subscribe` and `getSnapshot`, via React `useSyncExternalStore` in `src/useEngineSnapshot.ts`. Snapshots are frozen; copy before sorting or changing them.
- Every command method returns a Promise. Never assume a command's change is visible before its Promise settles; render from the snapshot.
- In Phase 4, only the expression in each app's `src/engine.ts` changes; screens, hooks, and the contract stay as they are. The Phase 4 Yjs and IndexedDB engine lives in `packages/revenant-core`, satisfies `RevenantEngine`, and reuses the merge policy declaration, the conflict resolver, the seed data, the ordering rules, and `RevenantEngineError`.

## Merge policies

- Every synced entity must declare an explicit merge policy. Register each synced entity type in `SyncedEntityMap` (`src/contracts.ts`), and give its record and every field a policy in `MERGE_POLICY_DECLARATION` (`src/merge-policy.ts`).
- Use only the two canonical policy values, spelled exactly:
  - `append-only`: a field is set once at creation and never changes; records are only added (union by `id`), never removed.
  - `lww-logical-clock-audit`: a field may change after creation. Concurrent edits resolve by last-writer-wins on (logical clock, device id), and equal clocks pick `device-b`. Each conflict on an editable field (concurrent edits with different values) adds one `ConflictResolutionRecord` to the conflict audit log.
- Adding an entity type or a field without a policy fails the Type_Check (`npx tsc --noEmit`). Fix it by declaring the policy, never with a cast.
- Logical clocks, never wall-clock time, decide which edit wins.
- Resolve conflicts only with core's `resolveConflict`. Apps never merge data or resolve conflicts.

## Runtime constraints

- Never use paid or external AI APIs in the runtime of any workspace (`packages/revenant-core`, `apps/peti-kas`, `apps/ronda`): no AI API client packages and no requests to hosted AI services.
- Core uses ECMAScript built-ins plus `setTimeout` and `queueMicrotask` only, so it runs in Node.js and in browsers.
- No Yjs or IndexedDB packages (`yjs`, `y-*`, `@y-*`, `idb`, `dexie`, `localforage`, `fake-indexeddb`) in any workspace until Phase 4.

## Tooling rules

- Keep one non-solution `tsconfig.json` per workspace (no `"files": []` with project references). Its `include` must cover every `.ts` and `.tsx` file, including `vite.config.ts` and `vitest.config.ts`. Shared compiler options live in `tsconfig.base.json`.
- The Type_Check is `npx tsc --noEmit` run in the workspace folder. Root `npm run typecheck` runs it in every workspace and exits non-zero if any workspace fails.
- Core ships as TypeScript source with no build step (`exports` maps `.` to `./src/index.ts`), so core code uses erasable syntax only (`erasableSyntaxOnly`) and no path aliases.
- Root scripts must run in `cmd.exe` and `/bin/sh` with the same command: quote with double quotes, chain with `&&`, and use no single quotes and no inline environment variable assignments.
