# Revenant — Local-First Skeleton Crew for Offline-Resilient Apps

> **"Apps that don't die when the signal dies."**  
> Built for **Kiroween 2026 (Skeleton Crew Track)** — an offline-first TypeScript monorepo proving that a single shared local-first engine and deterministic conflict-resolution layer can power two completely distinct real-world applications without relying on cloud servers or paid APIs.

- **Live App 1 — Peti Kas (Offline Night-Market Cashbox):** `https://revenant-peti-kas.vercel.app/`
- **Live App 2 — Ronda (Offline Neighborhood Night-Watch Log):** `https://ronda-six-alpha.vercel.app/`
- **Demo Video (< 3 min):** `https://youtu.be/yQlE8ap4Wls?si=B5pEpvCj5wba-y9m`

---

## 20-Second Judge Quickstart: The Merge Ritual

Both applications include a built-in **Ritual Stage** (2-handset split workbench) so you can test concurrent offline divergence and deterministic CRDT reconciliation in one click—without manually toggling browser DevTools:

1. Open either **Peti Kas** or **Ronda** and switch the top dial to **Ritual Stage**.
2. Click **Load Conflict Demo** — both simulated handsets sever their signal (`Undead · offline`) and stage concurrent conflicting edits locally in `IndexedDB`.
3. Raise both **Signal Levers** back to `Alive · online`, then click **Initiate Merge Ritual**.
4. Watch the central copper conduit stitch both timelines together:
   - **Append-only ledger entries** converge to the exact same running Rupiah balance across both replicas.
   - **Concurrent field edits** resolve deterministically via logical clocks (`device-b` tie-break on equal clocks) and emit stamped **Conflict Verdict Slips** explaining *who won and why*.

*(You can also open the same deployed URL in two separate browser tabs to observe live cross-tab synchronization via `BroadcastChannel`, or turn on Airplane Mode on a phone to verify full PWA offline persistence.)*

---

## Monorepo Architecture

```text
Revenant/
├── .kiro/
│   ├── specs/revenant-foundation/   # Requirements, design, and task plan
│   ├── steering/                    # Always-active UI craft & architecture rules
│   └── hooks/                       # Automated PBT & repository compliance hooks
├── packages/
│   └── revenant-core/               # Shared Yjs + IndexedDB + BroadcastChannel engine,
│                                    # declarative merge policies, & 60 Vitest/PBT tests
├── apps/
│   ├── peti-kas/                    # App 1: Thermal-paper night-market cashbox ledger
│   └── ronda/                       # App 2: Matte slate-iron night-watch field radio
└── scripts/
    └── foundation-checks.test.mjs   # 206 automated architecture, WCAG, & repo checks