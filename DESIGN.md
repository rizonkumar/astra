# Flint — Design System

> Single source of truth for UI. If code drifts from this file, this file wins.

## 1. Discovery

- **Artifact:** composite. (a) Pro tool / IDE workspace (dense, keyboard-first) — the core. (b) Auth / landing (sign-in gate that also sells the product). (c) Projects dashboard. (d) AI conversational panel inside the IDE. (e) Settings (model providers, API keys).
- **Who:** developers who live in Cursor / VS Code / Zed. Portfolio piece, so first impression matters, but the IDE must feel like a real tool, not a demo.
- **Primary action:** open a project and ship code with an AI pair, using _any_ model (Gemini free tier, BYOK OpenAI/Claude/Grok/…, or local Ollama).
- **Adjectives (locked):** precise · calm · fast · crafted · night-native.
- **Essence:** _instrument panel at night._

## 2. Aesthetic commitment

Dark graphite instrument panel. Surfaces are near-black with a faint cool cast; hierarchy comes from lightness steps and 1px edges, not shadows. Copy is short and plain. Micro-labels are uppercase monospace, like the engraved labels on a device. Color is scarce and therefore meaningful:

- **Ember** (warm amber-orange) = _you / primary action / active state_.
- **Tide** (teal) = _AI authored_ — ghost-text suggestions, agent messages, AI-edited lines, the model chip. Never used for generic buttons.

Light mode exists (paper-grey, same roles) but dark is the default and the hero.

### Signature move — "the keel"

Every _active_ thing gets a 2px ember **keel line**: the active editor tab (top edge), the selected file-tree row (left edge), the focused pane header (bottom edge), the primary nav item. Nothing else in the UI uses a colored stripe. Combined with the sail logo mark, this is the one thing people remember.

## 3. Typography

| Role               | Family                                 | Notes                                                                                        |
| ------------------ | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| Display            | **Bricolage Grotesque** (600/700)      | Landing headline, dashboard title, empty-state titles, wordmark. Tight tracking (-0.02em).   |
| UI / body          | **IBM Plex Sans** (400/500/600)        | All app chrome. 13px base inside the IDE, 15px on landing/dashboard.                        |
| Code / micro-label | **JetBrains Mono** (400/500)           | Editor, terminal, kbd, file paths, model ids, and `.label-micro` (10–11px, uppercase, +0.08em). |

Never Inter / Poppins / Roboto / system-ui as a visible face. Load via `next/font/google` in `src/app/layout.tsx` and expose `--font-display`, `--font-sans`, `--font-mono`.

**Scale** (ratio 1.2, base 13px app / 15px marketing): 11 · 13 · 15 · 18 · 22 · 27 · 32 · 48 (landing hero clamps 40→72). Use `tabular-nums` for counts, timestamps, sizes.

## 4. Color (OKLCH) — tokens live in `src/app/globals.css`

Dark (default):

| Token                    | Value                     | Role                                          |
| ------------------------ | ------------------------- | --------------------------------------------- |
| `--background`           | `oklch(0.165 0.006 255)`  | app canvas (editor bg)                        |
| `--sidebar`              | `oklch(0.185 0.006 255)`  | side panels, navbars (surface-1)              |
| `--card` / `--popover`   | `oklch(0.21 0.007 255)`   | surface-2: cards, menus, dialogs              |
| `--muted`                | `oklch(0.24 0.008 255)`   | hover fills, input bg                         |
| `--border`               | `oklch(0.29 0.008 255)`   | 1px edges                                     |
| `--foreground`           | `oklch(0.93 0.004 255)`   | primary text (never pure white)               |
| `--muted-foreground`     | `oklch(0.66 0.01 255)`    | secondary text (≥4.5:1 on bg)                 |
| `--primary` (ember)      | `oklch(0.76 0.155 62)`    | primary buttons, keel, focus ring             |
| `--primary-foreground`   | `oklch(0.2 0.03 62)`      | text on ember                                 |
| `--ai` (tide)            | `oklch(0.78 0.11 192)`    | AI-authored content only                      |
| `--success`              | `oklch(0.74 0.15 150)`    |                                               |
| `--warning`              | `oklch(0.82 0.15 85)`     |                                               |
| `--destructive`          | `oklch(0.66 0.19 25)`     |                                               |

60-30-10: graphite neutrals 60+, surfaces/borders 30, ember+tide ≤10 combined. No gradients on text. No indigo/violet anywhere.

## 5. Shape, depth, spacing

- **Radius:** two values only. `--radius-sm: 6px` (buttons, inputs, chips, rows), `--radius-lg: 10px` (dialogs, popovers, cards). The logo tile is the only exception.
- **Depth:** defined edges in the app (1px `--border`, lightness steps). Soft shadow **only** on floating overlays (menus, dialogs, toasts): `0 12px 32px -12px oklch(0 0 0 / 0.6)`. Never border + diffuse shadow on an in-flow element.
- **Spacing:** 4px base. Inside groups 4–8, between groups 12–16, between sections 32–64. IDE rows are 28px tall; nav bars 40px; status bar 24px.
- **Targets:** ≥ 28px in the IDE (pointer), ≥ 40px on touch breakpoints.

## 6. Layout

- **Landing (`/`, signed out)**: the marketing homepage below. App routes visited while signed out show `SignInRequiredView` (wordmark, one line, Sign in).
- **Dashboard (`/`)**: left-aligned, max-w-5xl. Header row (wordmark, settings, user). Command row: `New project` (primary), `Generate from prompt`, `Import from GitHub` — each with its kbd hint. Then a dense project table/list (name, relative updated time in tabular-nums, status chips for importing/exporting). Responsive: grid → single column; kbd hints hidden on touch.
- **IDE (`/projects/[id]`)**: navbar (40px) → [agent chat panel | file tree | editor/preview] with resizable splits → 24px status bar (model chip, autocomplete toggle, save state, cursor position). Under `md`: single pane with a bottom segmented switcher: Files · Code · Preview · Agent.

### Marketing homepage (`src/features/marketing`)

Server-rendered at `/` for signed-out visitors (`src/app/page.tsx` reads Clerk `auth()`; signed in → dashboard behind `AuthGate`). Client islands only for the CTAs (Clerk modals), the header's section nav, the agent demo and copy buttons.

- **Structure:** one content column (`WRAP`, max 1144px) and one split everywhere: text in columns 1–5, product UI in 6–12 (`SPLIT`, 24px gutter). Every section opens with an engraved **readout row** on a hairline: `01 / Agent` left, a mono fact right (`read · create · rename · delete`). Order: hero → agent → models → editor → preview → GitHub → keyboard → self-host → close → footer.
- **Imagery is the product:** every picture is a static, token-styled mock of real UI (`WindowFrame` chrome, `role="img"` + label): the IDE, the agent run with a diff, the ⌘K quick-edit review bar, the preview + terminal, the import dialog, the command palette, the Generate dialog. One project (`brave-teal-otter`, a counter app) runs through all of them. Tide only marks AI-authored text (ghost text, agent replies, AI-edited lines); removed lines use `--destructive`.
- **Real data:** the models table is built from `PROVIDER_LIST` / `FALLBACK_MODEL_REFS` (default row carries the keel); shortcuts and setup steps mirror the README.
- **Keel:** header nav marks the section in view (`keel-bottom`, IntersectionObserver); default provider row; active tab/file/node inside mocks. No other coloured stripes.
- **Motion (transform/opacity only, all off under reduced motion):** hero entrance (`animate-rise-in`, staggered) with the inline suggestion fading in (`animate-ghost-in`); the **agent run** — rewinds while off-screen, plays once when 45% visible (prompt → Reading/Read → Editing/Edited → diff → reply → preview updates), with a Replay button. The server renders the finished state, so no-JS and crawlers see everything. A slow pulse travels the GitHub flow connectors.
- **Fallback:** without Clerk/Convex env the primary CTA becomes "Set up Flint" → `#self-host` and Sign in is hidden.

## 7. Components & states

Every interactive component specifies default / hover / active / focus-visible / disabled / loading / error / selected.

- Buttons ranked by importance: `default` (ember, one per view), `secondary`/`outline` (graphite), `ghost` (icons, toolbars). Never color a button by meaning except destructive confirmations.
- Focus: `outline: 2px solid var(--ring); outline-offset: 2px` — ring is ember. Never removed without replacement.
- Forms: real `<Label>`, inline errors under the field in `--destructive`, input keeps the value.
- Empty states: display-font title + one sentence + one action. No illustrations.
- Loading: skeleton rows matching final layout; spinners only inside buttons.
- Toasts (sonner): surface-2, 1px border, overlay shadow; icon colored by state.
- Kbd: JetBrains Mono 11px, `--muted` bg, 1px border.

## 8. Motion

Tokens: `--duration-fast: 120ms`, `--duration-normal: 180ms`, `--duration-slow: 260ms`, `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. Transform + opacity only. Popovers scale from trigger (0.97 → 1). Agent "thinking" uses a subtle tide shimmer on the text, not a pulsing dot. High-frequency actions (typing, tree expand) are instant. Respect `prefers-reduced-motion` (disable shimmer and scale).

## 9. Iconography

lucide-react at **1.5 stroke**, 16px in chrome, 14px in dense rows. File icons from `@react-symbols/icons`. Provider logos: plain text wordmarks or `react-icons/si` monochrome glyphs in `--muted-foreground`; never colored brand logos side by side.

## 10. Brand assets

- **Mark:** a sail — a tall right-triangle with a diagonal cut that leaves a thin gap (the "seam"), ember on transparent. Files: `public/logo.svg` (mark), `public/logo-wordmark.svg`, `src/app/icon.svg` (mark on graphite tile, radius 22%), `src/app/apple-icon.png`, `src/app/favicon.ico`, `src/app/opengraph-image.tsx`.
- **Wordmark:** "flint" lowercase, Bricolage Grotesque 700, -0.03em.

## 11. Accessibility gate

WCAG 2.2 AA: text ≥ 4.5:1, UI edges ≥ 3:1 where they carry meaning, visible focus everywhere, full keyboard operation (command palette ⌘K, ⌘J new project, ⌘I import, ⌘L focus agent, ⌘K in editor = quick edit, ⌘S noop-save toast), aria-labels on icon buttons, color never the only signal (status chips carry text), reduced motion respected.

## 12. Slop audit

Bans in this codebase: Inter/Poppins as visible faces, purple/indigo, gradient text, glassmorphism, glow shadows, pulsing dots on non-live content, feature-card grids with icon tiles, hero-3-cards-testimonials boilerplate, radius > 12px on cards.

_Changelog_ — v1.0 (2026-12-20): initial system for Flint rebrand.
