# Flint — Design System

> Single source of truth for UI. If code drifts from this file, this file wins.

## 1. Discovery

- **Artifact:** composite. (a) Pro tool / IDE workspace (dense, keyboard-first) — the core. (b) Auth / landing (sign-in gate that also sells the product). (c) Projects dashboard. (d) AI conversational panel inside the IDE. (e) Settings (model providers, API keys).
- **Who:** developers who live in Cursor / VS Code / Zed. Portfolio piece, so first impression matters, but the IDE must feel like a real tool, not a demo.
- **Primary action:** open a project and ship code with an AI pair, using _any_ model (Gemini free tier, BYOK OpenAI/Claude/Grok/…, or local Ollama).
- **Adjectives (locked):** precise · calm · fast · crafted · night-native.
- **Essence:** _instrument panel at night._

## 2. Aesthetic commitment

Dark graphite instrument panel. Surfaces are near-black with a faint cool cast; hierarchy comes from lightness steps and 1px edges, not shadows. Copy is short and plain. Micro-labels are uppercase monospace, like the engraved labels on a device. Color is almost absent: Flint is **monochrome** (neutral greys, white primary in dark mode, near-black in light mode), like a precision instrument. The only hue in the chrome is:

- **Tide** (teal) = _AI authored_ — ghost-text suggestions, agent messages, AI-edited lines, the model chip. Never used for generic buttons.

Light mode exists (paper-grey, same roles) but dark is the default and the hero.

### Active state — quiet fills, no stripes

Active and selected things (sidebar rows, file-tree rows, editor tabs, activity-bar items, segmented-control segments, nav items) are shown with a **filled surface step** — one tone lighter than their container, `rounded-md`, optionally a faint shadow on raised pills. **No accent lines**: no left borders, no underlines, no top/bottom stripes on active items, and no decorative short rules on cards or section headings. (The earlier "keel" line was dropped in v1.2 — the owner found it read as AI-generated.)

## 3. Typography

| Role               | Family                            | Notes                                                                                           |
| ------------------ | --------------------------------- | ----------------------------------------------------------------------------------------------- |
| Display            | **Bricolage Grotesque** (600/700) | Landing headline, dashboard title, empty-state titles, wordmark. Tight tracking (-0.02em).      |
| UI / body          | **IBM Plex Sans** (400/500/600)   | All app chrome. 13px base inside the IDE, 15px on landing/dashboard.                            |
| Code / micro-label | **JetBrains Mono** (400/500)      | Editor, terminal, kbd, file paths, model ids, and `.label-micro` (10–11px, uppercase, +0.08em). |

Never Inter / Poppins / Roboto / system-ui as a visible face. Load via `next/font/google` in `src/app/layout.tsx` and expose `--font-display`, `--font-sans`, `--font-mono`.

**Scale** (ratio 1.2, base 13px app / 15px marketing): 11 · 13 · 15 · 18 · 22 · 27 · 32 · 48 (landing hero clamps 40→72). Use `tabular-nums` for counts, timestamps, sizes.

## 4. Color (OKLCH) — tokens live in `src/app/globals.css`

Dark (default):

| Token                  | Value                  | Role                                                                    |
| ---------------------- | ---------------------- | ----------------------------------------------------------------------- |
| `--background`         | `oklch(0.155 0 0)`     | canvas: editor, page ground                                             |
| `--sidebar`            | `oklch(0.18 0 0)`      | panel: side panels, navbars (surface-1)                                 |
| `--card`               | `oklch(0.21 0 0)`      | raised: cards, composer, tiles (surface-2)                              |
| `--popover`            | `oklch(0.23 0 0)`      | overlay: menus, dialogs, toasts (surface-3)                             |
| `--muted`              | `oklch(0.25 0 0)`      | hover fills, input bg                                                   |
| `--border`             | `oklch(0.275 0 0)`     | 1px edges                                                               |
| `--foreground`         | `oklch(0.94 0 0)`      | primary text (never pure white)                                         |
| `--muted-foreground`   | `oklch(0.7 0 0)`       | secondary text                                                          |
| `--faint-foreground`   | `oklch(0.63 0 0)`      | tertiary: meta, counts, hints (≥4.5:1 on every surface up to `--muted`) |
| `--primary`            | `oklch(0.96 0 0)`      | primary buttons (white on black), focus                                 |
| `--primary-foreground` | `oklch(0.17 0 0)`      | text on primary                                                         |
| `--ai` (tide)          | `oklch(0.78 0.11 192)` | AI-authored content only                                                |
| `--success`            | `oklch(0.74 0.15 150)` |                                                                         |
| `--warning`            | `oklch(0.76 0.13 55)`  | ember orange; never yellow or amber                                     |
| `--destructive`        | `oklch(0.66 0.19 25)`  |                                                                         |

Hierarchy is tonal: canvas → panel → raised → overlay, each a visible lightness step, so fewer borders are needed. Text has three tiers (foreground, muted, faint). Neutrals carry everything; tide (AI) and semantic states are the only hues, ≤5% of any screen. No gradients on text. No indigo/violet anywhere.

## 5. Shape, depth, spacing

- **Radius:** two values only. `--radius-sm: 6px` (buttons, inputs, chips, rows), `--radius-lg: 10px` (dialogs, popovers, cards). The logo tile is the only exception.
- **Depth:** defined edges in the app (1px `--border`, lightness steps). Soft shadow **only** on floating overlays (menus, dialogs, toasts): `0 12px 32px -12px oklch(0 0 0 / 0.6)`. Never border + diffuse shadow on an in-flow element.
- **Spacing:** 4px base. Inside groups 4–8, between groups 12–16, between sections 32–64. IDE rows are 28px tall; nav bars 40px; status bar 24px.
- **Targets:** ≥ 28px in the IDE (pointer), ≥ 40px on touch breakpoints.

## 6. Layout

- **Landing (`/`, signed out)**: the marketing homepage below. App routes visited while signed out show `SignInRequiredView` (wordmark, one line, Sign in).
- **Dashboard (`/`)**: left-aligned, max-w-5xl. Header row (wordmark, settings, user). Command row: `New project` (primary), `Generate from prompt`, `Import from GitHub` — each with its kbd hint. Then a dense project table/list (name, relative updated time in tabular-nums, status chips for importing/exporting). Responsive: grid → single column; kbd hints hidden on touch.
- **IDE (`/projects/[id]`)**: navbar (40px) → [44px activity bar | sidebar (Explorer · Search · Source Control · History) | editor/preview (one or two editor groups, ⌘\\) | agent panel] with resizable splits → 24px status bar (branch, save state, cursor, spaces, language, latest-run token/cost meter, autocomplete toggle, model chip). The activity bar's open view and the focused group's active tab are shown with a filled surface step, never a line. Zen mode (⌘K Z) hides everything but the editor. Under `md`: single pane with a bottom segmented switcher: Files · Code · Preview · Agent; the activity bar becomes a 40px view row at the top of Files.
- **Editor review states:** ⌘K proposals render inline before anything changes: removed lines struck through on a `--destructive` tint, added lines in tide with a 2px tide edge; each hunk has Accept / Reject, ⌘↵ / Esc resolve the rest. Tab-to-jump hints (rename the next occurrence) show the new name in tide plus a Tab key cap.

### Marketing homepage (`src/features/marketing`)

Server-rendered at `/` for signed-out visitors (`src/app/page.tsx` reads Clerk `auth()`; signed in → dashboard behind `AuthGate`). Benchmarked against cursor.com, devin.ai and grok.com/product/build: one huge line, a product window that owns the first screen, few chapters, very little copy. Client islands: CTAs (Clerk modals), header nav, the hero demo, the layout toggle, the model picker, the runtime moment, the copy button, two spark canvases.

- **Ground and light (monochrome):** the page sits on `.mk-ground` (background mixed 48% toward black) with a static grain (`.mk-grain`, under every window, never over UI). Drama comes from light, not hue: a full-width **strike line** (`.mk-strike`) on the hero window's top edge, light pooling above it (`.mk-pool`), and greyscale **sparks** drifting up off it (`SparkField`, 2D canvas). The close mirrors it: sparks rising from a strike line at the foot (`.mk-pool-up`). Windows are lifted with `.mk-window` (1px foreground edge, lit top lip, deep shade). Tide marks AI content only (model chips, plan ticks, added diff lines, ghost text).
- **Structure:** one column (`WRAP`, max 1280px; text and product windows share its edges). Hero → 4 chapters → close → footer. Each chapter (`Chapter`) is one idea: a mono label, a large heading (cols 1–7) with ≤2 sentences opposite (cols 9–12), then one large picture.
  1. **Hero:** eyebrow, H1 "The agent that builds in your browser." (`clamp(3rem,7.2vw,6.5rem)`), one sentence, Start/Set up + View the source; then the Agent layout at full column width (threads · run · Changes) with the live preview card as a satellite over the sidebar.
  2. **Agent & Editor** (`#layouts`): a real toggle cross-fades the Editor layout (chat, tree, inline suggestion + Tab) and the Agent layout on a different finished task.
  3. **Models** (`#models`): every provider from `PROVIDER_LIST` set as a large typographic index; hover/click drives a model-picker window built from the real catalog (Ollama shows its local server).
  4. **Preview** (`#runtime`): terminal + live preview; the visitor's app is a light page (`.mk-paper`) inside the dark window, the page's one bright moment.
  5. **Self-host** (`#self-host`): one copyable clone command and two links.
  6. **Close:** "Strike once. Ship the rest." with the mark, one line, the primary CTA.
- **Motion (transform/opacity only):** hero entrance (`animate-rise-in`, staggered; the H1 is not delayed). The hero demo loops while on screen (`usePlayInView`): a cursor clicks New thread (the visible reset), types the prompt, sends; the plan ticks, Read/Edited log rows land, the diff fills Changes, the reply streams, the preview gains Reset and the cursor tries it. The runtime terminal plays once in view. Sparks start in `requestIdleCallback` after first paint, pause off screen and in hidden tabs. Under `prefers-reduced-motion` nothing plays and the server-rendered finished frames stay; crawlers and no-JS see every word.
- **Fallback:** without Clerk/Convex env the primary CTA reads "Set up Flint" → `#self-host` and Sign in is hidden.

## 7. Components & states

Every interactive component specifies default / hover / active / focus-visible / disabled / loading / error / selected.

- Buttons ranked by importance: `default` (white primary, one per view), `secondary`/`outline` (graphite), `ghost` (icons, toolbars). Never color a button by meaning except destructive confirmations.
- Focus: `outline: 2px solid var(--ring); outline-offset: 2px` — ring is neutral grey. Never removed without replacement.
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

- **Mark:** a knapped flint shard split by a facet seam, with a four-point spark, in near-white (`#F2F2F2`) on transparent; app icon is the mark on a near-black tile (`#0E0E0E`, radius 22%). Files: `public/logo.svg`, `public/logo-wordmark.svg`, `src/app/icon.svg`, `src/app/apple-icon.png`, `src/app/favicon.ico`, `src/app/opengraph-image.tsx`.
- **Wordmark:** "flint" lowercase, Bricolage Grotesque 700, -0.03em.

## 11. Accessibility gate

WCAG 2.2 AA: text ≥ 4.5:1, UI edges ≥ 3:1 where they carry meaning, visible focus everywhere, full keyboard operation (command palette ⌘K, ⌘J new project, ⌘I import, ⌘L focus agent, ⌘K in editor = quick edit, ⌘S noop-save toast), aria-labels on icon buttons, color never the only signal (status chips carry text), reduced motion respected.

## 12. Slop audit

Bans in this codebase: Inter/Poppins as visible faces, purple/indigo, gradient text, glassmorphism, glow shadows, pulsing dots on non-live content, feature-card grids with icon tiles, hero-3-cards-testimonials boilerplate, radius > 12px on cards.

_Changelog_ — v1.2 (2026-12-20): removed the keel line; active states are filled surfaces. v1.0 (2026-12-20): initial system for Flint rebrand.
