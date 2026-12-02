# Roboko platform — design system

The locked visual system for the Roboko competition platform (React 19 + Vite +
Tailwind v4). Source of truth for tokens is `src/index.css` (`@theme`); this file
records the intent so future changes do not drift.

- **Genre:** modern-minimal
- **App shape:** Workbench — one shell (masthead → page title → toolbar → content)
  shared by every role. Consistency is correct for an app; variety comes from
  content shape, not a different chrome per page.
- **Audience:** event staff on laptops, jury on tablets, teams on phones, and an
  unattended projector running `/screen`.
- **Tone:** technical, warm, competitive. Not playful, not corporate.

## Typography

| Role | Token | Face |
| --- | --- | --- |
| Display / page titles / team names | `--font-display` | Anton (self-hosted) |
| Body / UI / tables | `--font-sans` | IBM Plex Sans (self-hosted, 400/500/600/700) |
| Numerals / codes / timers | `--font-mono` | system monospace |

- Anton is single-weight. Never fake bold on it; `font-synthesis-weight: none`.
- Headings are roman and uppercase only because the display face is a poster
  face. Body copy is sentence case.
- Uppercase + letter-spacing is reserved for **table headers and badges**. Field
  labels are sentence case at 14px/600. Do not track body text.
- One eyebrow per page is the maximum. The role ("Admin", "Jury", …) lives in the
  top bar — never repeat it as a page eyebrow.

## Colour

Cream paper, ink, wine accent, gold highlight. Tokens only; no raw hex or
`rgba()` in components.

| Token family | Use |
| --- | --- |
| `cream-50/100/200/300` | page paper, card surface, rules |
| `ink-200…950` | text hierarchy, dark screen surfaces |
| `brand-50/100/300/500/600/700/800/900` | actions, errors, live state, wine masthead |
| `gold-50/100/300/400/500/600/700/800` | highlight, qualified, champion, focus on wine |

- One red: `brand-*`. No Tailwind `red-*`.
- One success: gold (or clearly labelled neutral). No Tailwind `green-*`.
- Surfaces use cream, never `#fff` — except the printed credential sheet.
- Derived washes live in `:root` as `--wash-brand`, `--wash-gold`,
  `--rule-hairline`, `--shadow-card`. Extend those, don't inline values.

## Space and shape

- 4pt spacing rhythm via Tailwind's scale (1 = 4px). Page padding `p-4`/`sm:p-6`,
  card padding `p-4`/`sm:p-5`, section gap `space-y-4`/`space-y-6`.
- Radius: `rounded-lg` controls, `rounded-xl` cards, `rounded-full` pills.
- One containment layer per card. Cards never nest. Inside a card, separate
  groups with `divide-y` hairlines and a surface shift, not a second border.
- Hairline rules are `cream-200/300`; the wine masthead carries a 2px gold rule.

## Components

- **TopBar** — wine bar, gold diamond mark, one scrolling nav row on phones.
  Role label shown once.
- **PageHeader** — title + optional description/subtitle/actions. No eyebrow.
- **Card** — optional eyebrow/title/description header, body, optional footer.
- **Button** — `primary` wine · `secondary` outlined · `ghost` · `gold` · `danger`
  (wine-800). Sizes `sm` (`min-h-9`) and `md` (`min-h-11`).
- **Badge / StatusBadge** — pill, uppercase, tracked. Tones `neutral`, `red`,
  `gold`, `ink`, `softRed`.
- **Tabs** — real `role="tablist"`, roving tabindex, ←/→/Home/End.
- **Tables** — always wrapped in `overflow-x-auto`, always have a `<caption>`
  (sr-only is fine) and `scope="col"` on every header cell. Numeric columns use
  `tabular-nums`.

## Motion

- Motion is cut, not decorative. Animate `transform`/`opacity`/`color` only.
- The single pulse in the product is the live-connection dot.
- Every animation stops under `prefers-reduced-motion: reduce` (global rule in
  `src/index.css`). No auto-rotation without a visible pause control.
- Never animate a focus ring.

## Accessibility floor

- Skip link, visible `:focus-visible` outline (2px wine, 3px offset).
- Minimum 44px touch targets on primary actions (`min-h-11`).
- Dialogs trap focus and close on Escape.
- Status is never carried by colour alone — every tint has a label.
- `/screen` is watchable but must also survive a narrow viewport: flex column,
  `min-h-0` content region, internal scroll.

## Exports

Generated from the same `@theme` block in `src/index.css`. If tokens change,
change them there first, then mirror:

```css
@theme {
  --font-sans: "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif;
  --font-display: "Anton", "Arial Narrow", ui-sans-serif, sans-serif;
  --font-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;

  --color-cream-50: #fdfaf3;
  --color-cream-100: #f7f0e1;
  --color-cream-200: #ede2cc;
  --color-cream-300: #dccdb0;

  --color-ink-200: #cbbfae;
  --color-ink-400: #8c7c6e;
  --color-ink-500: #726356;
  --color-ink-600: #5a4c42;
  --color-ink-700: #3e332c;
  --color-ink-800: #2b231e;
  --color-ink-900: #1b1512;
  --color-ink-950: #0a0604;

  --color-brand-50: #fdf2ef;
  --color-brand-100: #f7ddd9;
  --color-brand-300: #e8a49d;
  --color-brand-500: #c41a1a;
  --color-brand-600: #a50000;
  --color-brand-700: #8c0000;
  --color-brand-800: #7a0000;
  --color-brand-900: #5e0000;

  --color-gold-50: #fdf8ea;
  --color-gold-100: #f5e9c4;
  --color-gold-300: #e0c25e;
  --color-gold-400: #c9a227;
  --color-gold-500: #a88424;
  --color-gold-600: #8a6818;
  --color-gold-700: #6e5210;
  --color-gold-800: #4f3a08;

  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
}
```
