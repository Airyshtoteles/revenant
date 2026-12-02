---
inclusion: always
---

# Revenant UI Craft

These rules apply to every screen, component, and style in Revenant: Peti Kas, Ronda, the `/style-tile` route, and the Ritual Stage. Name colors by token (`ink-alive-paper`) or by surface (paper, slate-iron, workbench). Hex values appear only in the surface sections and the two ink tables.

## Direction

Direction: **Tactile Field Instrument**. Every screen is a physical field tool (ledger book, field radio, workbench), never a generic SaaS dashboard.

- Draw controls as physical parts: keys, levers, dials, lamps, plates, rules, and stamps. Each control has distinct rest, pressed, and focus states, and a control that cannot act says why next to it.
- Group content into physical modules (paper slip, keypad, radio panel) divided by rules or seams.
- Layout rhythm: a 4 px grid on Tailwind spacing steps 1, 2, 3, 4, 6, 8, and 12 (4 to 48 px). Tappable rows (ledger lines, patrol posts) keep a fixed 48 px pitch; telegraph log lines keep 24 px.
- Phone first: lay out Peti Kas and Ronda for a 360 px wide portrait screen in one column, with primary actions in the bottom half, within thumb reach.
- Motion is mechanical and brief. Transitions take 60 to 300 ms with ease-out and animate `transform` and `opacity` only (put a glow on a pseudo-element and fade its opacity). The only loops are the Resurrecting halo and the Merge Ritual pulses. No bounce, spring overshoot, parallax, or count-up figures.
- Wrap every animation in `motion-safe:` (in script, check `matchMedia('(prefers-reduced-motion: reduce)')`) and give it a static `motion-reduce:` end state.
- Labels are short verbs and nouns ("Record", "Void", "Merge") with no marketing copy and no exclamation marks.

## Prohibited

SaaS dashboard cards; generic gray boxes styled with `rounded-xl`; purple-green Halloween clichés; native OS emojis (use drawn SVG glyphs instead); native `<select>` dropdowns (use custom controls such as segmented dials or keypad pickers built from buttons with ARIA roles).

- SaaS dashboard cards: no KPI card grids, floating white cards with drop shadows, sidebar-and-top-bar admin shells, or decorative charts.
- Gray boxes: no `rounded-xl` or larger radius anywhere, and no neutral gray fills. Panels, keys, and plates use at most a 4 px radius (`rounded-none`, `rounded-xs`, `rounded-sm`); `rounded-full` is only for lamps, knobs, and rivets.
- Halloween clichés: no purple with slime green, neon text glow, ghosts, bats, skulls, cobwebs, tombstones, or dripping letters. The Revenant theme lives in the state names and the Merge Ritual.
- Emojis: no emoji or pictographic Unicode symbols (check marks, warning signs, stars) in UI text or source. Draw each glyph as an inline SVG with `aria-hidden="true"` beside a text label; a glyph-only button gets an `aria-label`.
- `<select>`: build pickers from `<button>` elements as a `role="radiogroup"` of `role="radio"` items with `aria-checked` and arrow-key movement.
- Also prohibited: glass blur (`backdrop-blur`), background gradients on panels or pages, status pills filled with a state ink, and generic spinners or skeleton shimmer (sync progress uses the Resurrecting mark).

## Peti Kas surface

Peti Kas (Offline Night-Market Cashbox): warm aged thermal paper and a ruled ledger book; paper `#F4EFE6`, carbon ink `#1C1917` (`ink-carbon`); hairline ledger grids; `tabular-nums` monospace figures; a heavy beveled calculator keypad.

- Paper is the only background. Keep it flat with no permanent fiber or noise texture, because grain signals Undead. The paper feel comes from the warm tone, the rules, and serrated tear edges on receipt slips (an SVG or CSS mask, never a bitmap).
- Hairline ledger grids: 1 px row rules in `ink-carbon` at 15% opacity on the 48 px pitch, a 1 px vertical rule at 30% opacity before the amount column, and a double rule (two 1 px lines, 2 px apart) above totals. No red margin line: crimson belongs to Conflict.
- Figures: IBM Plex Mono with `tabular-nums`, right-aligned in the amount column. Amounts are whole Rupiah with an `Rp` prefix and `Intl.NumberFormat('id-ID')` dot separators (Rp 15.000), never decimals. Pin the running total between the ledger and the keypad at 32 to 40 px.
- Expenses show a minus sign and the word "Expense" in `ink-carbon`, never red. A voided line stays in the ledger, struck through with one `ink-carbon` rule and marked with a boxed VOID stamp; never hide or delete it.
- Heavy beveled calculator keypad, docked at the bottom: 7 8 9 on the top row and 0, 00, 000 on the bottom row, plus a right-hand column with backspace (a drawn SVG glyph) and a tall primary key spanning three rows, like an adding machine's total bar. No decimal key. Keys are at least 56 px tall with 8 px gaps, and the physical keyboard drives the same keys (digits, Backspace, Enter).
- Key build: a paper face with a 2 px `ink-carbon` border, a 4 px radius, and 24 px IBM Plex Mono legends, sitting on a fixed `ink-carbon` base that shows 4 px below the face. Pressed (`:active`): the face moves down 2 px within 60 ms while the base stays put. The primary key is inverted: an `ink-carbon` face with a paper-colored legend.

## Ronda surface

Ronda (Offline Neighborhood Night-Watch Log): matte dark enamel field radio and patrol board; slate-iron `#121417`; etched aluminum labels; warm filament lantern indicators; a telegraph patrol log.

- Slate-iron is the only background and `ink-aluminum` the text ink. Matte means no gloss, glass, or blur: enamel panels meet at etched 1 px seams in `ink-aluminum` at 12% opacity, and depth comes from a 1 px top highlight in `ink-aluminum` at 8% opacity, never from shadows.
- Etched aluminum labels: Space Grotesk 500 at 12 px with `uppercase` and `tracking-widest`, in `ink-aluminum`, on nameplates outlined by a 1 px `ink-aluminum` rule at 30% opacity with a 2 px radius.
- Warm filament lantern indicators: round lamps 12 to 16 px across. A lit lamp is a solid disc in its state ink with a soft halo (the same ink at 40% opacity, blurred 8 px, on a pseudo-element). Keep the label 8 px from the lamp so the halo never sits under text. Lamps warm up over 200 ms, cool over 300 ms, and never flash or blink.
- Telegraph patrol log: a recessed strip between two seams, one IBM Plex Mono line per event (`22:41  device-a  <post name>  clear`) with 24-hour times in `tabular-nums`. New lines feed in with an 8 px slide over 150 ms.
- Patrol board: one 48 px row per post with the post name, its checkpoint mark, and the time and device id of its last edit. Checkpoint statuses are not states and never use a state ink. Draw them in `ink-aluminum` as square marks: `unvisited` an empty square, `clear` a square with a drawn check, and `alert` an inverted plate (slate-iron text on an `ink-aluminum` face) with a drawn exclamation bar and the word "Alert".
- Night use: keep bright areas small. The `alert` plate is the only `ink-aluminum` fill.

## Ritual Stage surface

Ritual Stage (Workbench Split View): dark charcoal workbench `#0F1114` framing two clearly labeled simulated handsets ("Handset A, device-a" and "Handset B, device-b") side by side, joined by a brass and copper central conduit for the Merge Ritual. Not built in this phase (Phase 0 and Phase 1).

- Lay out for a landscape laptop or projector at least 1024 px wide: Handset A on the left, Handset B on the right, the conduit between them. On narrower screens the stage scrolls sideways; never stack or shrink the handsets.
- Each handset is a device frame (a 1 px `ink-aluminum` rule at 30% opacity, 4 px radius) holding a full app screen on that app's surface. Inside a handset, use the inks of its screen's surface; on the workbench, use dark inks only.
- An etched nameplate above each handset reads "Handset A" in Space Grotesk and `device-a` in IBM Plex Mono (likewise for Handset B). Below each handset sit its state mark, its pending change count, and a Signal lever (`role="switch"`, `aria-checked="true"` while the signal is up) that severs and restores the signal.
- Conduit at rest: tarnished brass/copper drawn in `ink-resurrecting-dark` at 35% opacity, with a 1 px `ink-aluminum` highlight at 20% opacity along its top edge and no glow. The merge control sits at its center.
- Merge Ritual motion: while the snapshot reports both Peers `resurrecting`, pulses of full-strength `ink-resurrecting-dark` light run along the conduit from each handset to the other, crossing at the center, and repeat until the state changes. When both Peers return to `alive`, the conduit cools to rest over 300 ms and each new conflict record stamps into the audit strip (scale 1.04 to 1 over 120 ms). Drive every phase from engine snapshots, never from UI timers.
- Reduced motion (`prefers-reduced-motion: reduce`): no pulses and no stamp. The conduit switches to full `ink-resurrecting-dark` at once and returns to rest when the ritual ends, and records appear in place. The marks and labels still carry the state.

## State inks

State inks show the three Connection_Soul_States (Alive, Undead, Resurrecting) and the Conflict audit outcome. On screens they mark state and nothing else: not buttons, branding, sales, expenses, checkpoint statuses, or input errors. Input errors use the base ink, a drawn glyph, and a plain sentence beside the field. The only decorative uses of state inks are the Ritual Stage conduit and the PWA icons.

- Every state shows a shape plus a text label, never color alone. The shape is an `aria-hidden` SVG and the label is real text. On paper the shapes are printed marks; on dark surfaces they are lamps with halos.
- Alive (online), moss/emerald ink (`ink-alive-paper`, `ink-alive-dark`): a solid disc, steady. Label: "Alive · online".
- Undead (offline), cool slate/ash ink (`ink-undead-paper`, `ink-undead-dark`): a hollow ring with no halo. Label: "Undead · offline". The Undead state looks calm and normal, uses a subtle grain texture (a low-opacity, static noise layer), and is never shown in red. No blinking, warning glyphs, or error wording: the handset keeps working and says what is waiting ("3 changes waiting to merge").
- Undead grain: one SVG `feTurbulence` noise tile in the surface's Undead ink at no more than 6% opacity, as a `pointer-events-none` overlay across the Undead handset's whole screen, never animated. At that strength every permitted pair in the tables below keeps at least 4.5:1 over it.
- Resurrecting (syncing, Merge Ritual), burnished copper/amber ink (`ink-resurrecting-paper`, `ink-resurrecting-dark`): a ring with its lower half filled. On dark surfaces its halo breathes on a 1.2 s cycle while the shape stays at full ink. Label: "Resurrecting · syncing".
- Conflict (audit divergence), crimson ink (`ink-conflict-paper`, `ink-conflict-dark`): a diamond mark plus the word "Conflict". Conflict styling appears only for audit divergence, never for offline or syncing states. Show it only on conflict records and beside the field a record names. Each record shows both values, both clocks, the winning device, and the full reason.
- Shape grammar: round marks are connection states, square marks are checkpoint statuses, and the diamond is Conflict.
- Announce each state change once in an `aria-live="polite"` region ("Handset A is offline", "Merge complete: 2 conflicts resolved").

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

**Base ink table.** The two base inks used for plain text, with the same columns and the same parentheses rule.

| Token | State | Surface group | Hex | vs `#F4EFE6` | vs `#121417` | vs `#0F1114` | Status |
|---|---|---|---|---|---|---|---|
| `ink-carbon` | Plain text | Paper | `#1C1917` | 15.27 | (1.06) | (1.08) | Pass |
| `ink-aluminum` | Plain text | Dark | `#D7DCE2` | (1.20) | 13.38 | 13.71 | Pass |

## Contrast rule

Every state ink reaches at least 4.5:1 against each surface it is used on, judged on the unrounded ratio; paper inks are used only on the paper surface and dark inks only on the dark surfaces. This is the WCAG AA level for normal text, and the base inks follow the same rule.

- All ratios use the WCAG 2.x relative luminance formula and are shown rounded to two decimals; pass or fail is judged on the unrounded ratio. Every row reaches at least 4.5:1 on each surface of its own group, so every Status cell reads `Pass`.
- Text, glyphs, and state shapes use inks at full opacity; never derive tints. Lower opacity is allowed only for decoration that carries no meaning alone: rules, seams, highlights, halos, the Undead grain, and the resting conduit.
- Only base inks may be inverted: a surface color as text on a base-ink face (paper on `ink-carbon`; slate-iron or workbench on `ink-aluminum`). Contrast is symmetric, so the table ratio holds.
- Use no color outside the three surfaces and these tables. Adding a color is a design change: ask first, then add its row with all three measured ratios.

## Typography

Only the free Google Fonts `IBM Plex Mono`, `Newsreader`, and `Space Grotesk`. Suggested roles: Space Grotesk for labels and body text, Newsreader for headings, IBM Plex Mono for amounts, clocks, and identifiers. Numeric figures set in IBM Plex Mono use `tabular-nums`.

- Fallbacks are generic families only (`ui-sans-serif`, `system-ui`, `sans-serif`, `ui-serif`, `serif`, `ui-monospace`, `monospace`); never name another family.
- Scale: etched labels 12 px with `uppercase` and `tracking-widest` (Space Grotesk 500); body text 16 px or larger at 1.5 line height; headings 24 to 40 px (Newsreader 500 or 600); row figures 16 to 18 px and totals 32 to 40 px (IBM Plex Mono 500). Nothing below 12 px.
- Set identifiers (`device-a`, entry ids, logical clocks) and times in IBM Plex Mono, and words people wrote (notes, post names) in Space Grotesk. Write label text in sentence case and apply the etched style with `uppercase`.

## Touch targets

Every interactive element has a touch target of at least 44×44 CSS pixels (WCAG 2.2 SC 2.5.5).

- Use `min-h-11 min-w-11` (44 px) or larger. A small graphic, such as a 12 px lamp or a 16 px glyph, sits inside a full 44 px target through padding; never shrink the target to the graphic.
- Leave at least 8 px between adjacent targets.
- Build every control from a real `<button>`, `<a>`, or `<input>`, never a clickable `<div>`.
- Focus: every interactive element shows a ring on `:focus-visible`, a 2 px solid outline in the surface's base ink (`ink-carbon` on paper, `ink-aluminum` on dark surfaces) at a 2 px offset. Never remove an outline without this replacement, and never let a pinned bar cover the focused element.

## Tailwind usage

Use complete, static class names; never build class names from string fragments, because Tailwind detects classes as plain text.

- Map states and variants through lookup objects whose values are complete class strings; never interpolate a name such as `text-ink-${state}-dark`.
- From the Phase 2 style tile on, declare each surface and ink once in the app stylesheet's `@theme` block, named after its token (`--color-ink-alive-paper` gives `text-ink-alive-paper`) or surface (`--color-surface-paper`, `--color-surface-slate-iron`, `--color-surface-workbench`). Components use those names only: no raw hex values and no default palette colors (`white`, `black`, `gray-*`, `slate-*`, `zinc-*`, `purple-*`, `green-*`).
