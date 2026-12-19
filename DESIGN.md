# Ilm Design System (`DESIGN.md`)

Ilm is a zero-prose comparative scripture engine across eleven traditions in **English (LTR)**, **Arabic (RTL)**, and **Hebrew (RTL)**. Every visual decision serves three goals: primary-source legibility, verifiable provenance without visual noise, and equal polish across LTR and RTL scripts.

---

## 1. Token → Consumer Mapping

All design tokens live in [`apps/web/src/app/globals.css`](apps/web/src/app/globals.css) as RGB-channel or CSS custom properties and are mapped into Tailwind in [`apps/web/tailwind.config.ts`](apps/web/tailwind.config.ts). Components **must** consume semantic Tailwind keys or CSS variables — raw `#hex` colors and arbitrary `[...px]` values are lint errors under `ilm-design-system/no-raw-values`.

### Surfaces, Hairlines & Ink
| CSS Custom Property | Tailwind Theme Key | Role |
|---|---|---|
| `--bg` | `bg-bg` | Primary page canvas |
| `--panel` | `bg-panel` | Card & recessed container surface |
| `--raised` | `bg-raised` | Elevated inset surface (inputs, quote boxes, telemetry bars) |
| `--line` | `border-line` | Primary 1px hairline border |
| `--line-soft` | `border-line-soft` | Subtle internal divider |
| `--fg` | `text-fg` | Primary text (≥ 13:1 contrast) |
| `--fg-muted` | `text-fg-muted` | Secondary text (≥ 5.8:1 contrast) |
| `--fg-faint` | `text-fg-faint` | Metadata, captions, tabular indices |
| `--accent` / `--accent-hover` | `bg-accent` / `text-accent` | Primary action & active state |
| `--accent-soft` / `--accent-fg` | `bg-accent-soft` / `text-accent-fg` | Soft highlight tint / text on accent |

### Semantic Status & Role Tokens (WCAG 2.2 AA ≥ 4.5:1 in Light & Dark)
| Semantic Intent | CSS Custom Properties | Tailwind Consumer Classes | Used For |
|---|---|---|---|
| **Success / Exact / Direct** | `--status-ok-bg`, `--status-ok-fg`, `--status-ok-border` | `bg-status-ok-bg text-status-ok-fg border-status-ok-border` | `verified_exact`, `direct` role, cache hit badge |
| **Info / Paraphrase / Narrative** | `--status-info-bg`, `--status-info-fg`, `--status-info-border` | `bg-status-info-bg text-status-info-fg border-status-info-border` | `verified_paraphrase`, `narrative` role |
| **Warning / Cooling Down / Counterpoint** | `--status-warn-bg`, `--status-warn-fg`, `--status-warn-border` | `bg-status-warn-bg text-status-warn-fg border-status-warn-border` | `citation_not_found`, `counterpoint`, Savant fallback banner |
| **Danger / Mismatch / Error** | `--status-danger-bg`, `--status-danger-fg`, `--status-danger-border` | `bg-status-danger-bg text-status-danger-fg border-status-danger-border` | `mismatch`, API/rate-limit error alerts |
| **Neutral / Citation Only** | `--status-neutral-bg`, `--status-neutral-fg`, `--status-neutral-border` | `bg-status-neutral-bg text-status-neutral-fg border-status-neutral-border` | `citation_verified_no_quote`, secondary pills |
| **Metaphor (Accent Violet)** | `--status-violet-bg`, `--status-violet-fg`, `--status-violet-border` | `bg-status-violet-bg text-status-violet-fg border-status-violet-border` | Savant `metaphor` role |
| **Allusion (Accent Rose)** | `--status-rose-bg`, `--status-rose-fg`, `--status-rose-border` | `bg-status-rose-bg text-status-rose-fg border-status-rose-border` | Savant `allusion` role |

### Radius, Elevation & Motion
| CSS Custom Property | Value (Default) | Under `prefers-reduced-motion: reduce` | Tailwind / CSS Consumer |
|---|---|---|---|
| `--radius-sm` / `--radius-md` / `--radius-lg` / `--radius-pill` | `0.5rem` / `0.75rem` / `1rem` / `9999px` | Unchanged | `rounded-lg`, `rounded-xl`, `rounded-2xl`, `rounded-full` |
| `--shadow-xs` / `--shadow-sm` / `--shadow-md` | Subtle hairline-first elevation | Unchanged | `shadow-xs`, `shadow-sm`, `shadow-md` |
| `--dur-fast` | `120ms` | **`0ms`** | Micro-interactions (hover, active, chevron rotate) |
| `--dur-base` | `180ms` | **`0ms`** | Disclosures, drawer slides, pill transitions |
| `--ease-out` | `cubic-bezier(0.22, 1, 0.36, 1)` | Unchanged | All purposeful transitions (never > 200ms) |

---

## 2. Logical CSS & RTL Parity Contract

Enforced by `ilm-design-system/logical-properties` (ESLint error on governed components):
- Always use logical spacing and positioning: `ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`, `border-s-*`, `border-e-*`, `rounded-s-*`, `rounded-e-*`.
- Never use physical `ml-*`, `mr-*`, `pl-*`, `pr-*`, `left-*`, `right-*`, `text-left`, `text-right`.
- Use `dir="auto"` on user-entered text and quotes; use explicit `dir={getLanguageDirection(lang)}` on primary-source scripture.
- Format all numeric counts, percentages, and USD cost readouts via `Intl.NumberFormat` in [`apps/web/src/lib/format.ts`](apps/web/src/lib/format.ts) with `tabular-nums`.

---

## 3. Accessibility & `aria-live` Budget

- **Contrast:** Minimum WCAG 2.2 AA (≥ 4.5:1 normal text, ≥ 3:1 large text & UI borders) verified automatically by `design-tokens.test.ts` in both light and dark modes.
- **Focus:** Keyboard-only `:focus-visible` ring (`ring-2 ring-accent/60 ring-offset-2 ring-offset-bg`).
- **Progressive Disclosure:** Triggers must carry `aria-expanded` and `aria-controls="<panel-id>"`, remain keyboard-operable (`Enter`/`Space`), and preserve focus on the trigger across toggles.
- **`aria-live` Budget:**
  - `role="status"` + `aria-live="polite"`: Savant completion, compact telemetry updates, audit summaries, cache refreshes.
  - `role="alert"` + `aria-live="assertive"`: Rate-limit, budget exhaustion, fallback activation, and API errors **only**.
  - **Never** stack `polite` and `assertive` on the same element.

---

## 4. Skeletons & Perceived Performance

- Loading skeletons in [`apps/web/src/components/Skeletons.tsx`](apps/web/src/components/Skeletons.tsx) mirror the exact vertical geometry of the final rendered layout (preventing CLS).
- Skeleton containers carry `aria-busy="true"` and an `sr-only` loading announcement.
- `.skeleton-shimmer` collapses to a static flat fill (no animation) under `prefers-reduced-motion: reduce`.
- Long card lists apply `.cv-auto` (`content-visibility: auto; contain-intrinsic-size: auto 220px`) to skip off-screen layout/paint on mobile.

---

## 5. Brand Mark, Accent & Source Hues

The interface accent is one token per theme: `#1a73e8` in light and the
Yada Ilm emerald `#34d399` in dark, with `--accent-hover` / `--accent-soft`
following the same hue. Primary actions, active pills and focus rings all read
that token, so dark mode cannot quietly fall back to a royal-blue action color.
The logo mark is drawn in solid `#1a73e8` in both themes; it is the signature
mark, not an interactive state, and stays legible against both surfaces.

Source hues are categorical, not the accent. Each tradition keeps its own hue in
text chips and the journey graph (Quran emerald, Torah blue, Talmud brown, and
so on); those are deliberate encodings and should not be "corrected" to the
accent. Success and neutral states use the `status-*` tokens rather than a
hardcoded emerald, so there is one green per meaning.
