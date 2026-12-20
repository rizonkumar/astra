<p>
  <img src="public/logo-wordmark.svg" alt="Flint" height="40" />
</p>

**Flint is an AI code editor that runs in the browser and works with any model.** Open a project, edit it in a real editor, run it in a live preview, and let an agent write and change files for you. Start free on Gemini, bring your own OpenAI / Claude / Grok / Groq / DeepSeek / OpenRouter key, or point it at a local Ollama.

## Features

- **Editor** — CodeMirror 6 with syntax highlighting, minimap, indentation guides and tabs for open files.
- **Inline suggestions** — ghost-text completions as you type; press <kbd>Tab</kbd> to accept.
- **Quick edit** — select code, press <kbd>⌘K</kbd>, describe the change. Paste a URL and the model can read it (Firecrawl).
- **Agent chat** — a conversation panel whose agent can read, create, rename and delete files in the project. Runs in the background (Inngest), so it keeps going if you close the tab. Cancel or retry any message.
- **Live preview** — the project boots in a WebContainer with a terminal; install and dev commands are configurable per project.
- **Any model** — pick separate models for chat and autocomplete. Keys are encrypted (AES-GCM) before they reach the database.
- **GitHub** — import a repository into a new project, or export a project to a new repository, through your Clerk-connected GitHub account.
- **Generate from prompt** — describe an app and the agent scaffolds the first version.
- **Projects dashboard** — command palette, rename, delete, live import/export status.
- **Dark and light themes**, responsive down to phone width, keyboard-first.

## Models

| Provider   | Key                             | Notes                                     |
| ---------- | ------------------------------- | ----------------------------------------- |
| Gemini     | `GOOGLE_GENERATIVE_AI_API_KEY`  | Default. Free tier works for chat + completions. |
| OpenAI     | `OPENAI_API_KEY`                |                                           |
| Claude     | `ANTHROPIC_API_KEY`             |                                           |
| Grok       | `XAI_API_KEY`                   |                                           |
| Groq       | `GROQ_API_KEY`                  | Free tier, very fast open models.         |
| DeepSeek   | `DEEPSEEK_API_KEY`              |                                           |
| OpenRouter | `OPENROUTER_API_KEY`            | Any model on OpenRouter.                  |
| Ollama     | `OLLAMA_BASE_URL` (no key)      | Local models, discovered at runtime.      |

Server-wide keys in `.env.local` are optional fallbacks. Each user can add their own keys in **Settings → Models & keys** (<kbd>⌘,</kbd>), which take priority.

**Ollama** works when the Next.js server can reach it, so run Flint locally next to `ollama serve` (default `http://localhost:11434`) and pull a model first, e.g. `ollama pull qwen2.5-coder`.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js app<br/>React 19 · CodeMirror 6]
    WC[WebContainer<br/>preview + terminal]
  end

  subgraph Next.js server
    API[Route handlers<br/>/api/*]
    AI[AI SDK<br/>provider registry]
  end

  Clerk[(Clerk<br/>auth + GitHub OAuth)]
  Convex[(Convex<br/>projects · files · messages · settings)]
  Inngest[[Inngest<br/>agent runs · import · export]]
  Models{{Gemini · OpenAI · Claude · Grok<br/>Groq · DeepSeek · OpenRouter · Ollama}}
  GitHub[(GitHub)]

  UI <-->|realtime queries| Convex
  UI --> API
  UI --> WC
  UI --- Clerk
  API --> AI --> Models
  API -->|events| Inngest
  Inngest --> AI
  Inngest -->|internal key| Convex
  Inngest --> GitHub
  API --- Clerk
```

- **Convex** stores everything and pushes changes to the UI in real time. Browser calls are authorized with the Clerk JWT; trusted server code uses a shared internal key.
- **Inngest** runs long jobs (agent conversations, GitHub import/export) outside the request, with retries and cancellation.
- **Route handlers** resolve the user's model and key, then call the AI SDK for completions, quick edits and model listing.

## Setup

Requirements: Node.js 20.9+, a [Convex](https://dashboard.convex.dev) project, a [Clerk](https://dashboard.clerk.com) app, and at least one model (a free [Gemini key](https://aistudio.google.com/apikey) or Ollama).

```bash
npm ci
cp .env.example .env.local
```

1. **Convex** — `npx convex dev` logs you in, creates a deployment and fills `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL`.
2. **Clerk** — copy the publishable and secret keys. Create a JWT template named `convex` and set `CLERK_JWT_ISSUER_DOMAIN` (in `.env.local` **and** the Convex dashboard). Enable GitHub as a social connection with the `repo` scope if you want import/export.
3. **Secrets** — generate both and set `FLINT_CONVEX_INTERNAL_KEY` in the Convex dashboard too:
   ```bash
   openssl rand -hex 32     # FLINT_CONVEX_INTERNAL_KEY
   openssl rand -base64 32  # FLINT_ENCRYPTION_KEY
   ```
4. **Models** — set `GOOGLE_GENERATIVE_AI_API_KEY` and/or `OLLAMA_BASE_URL`. Everything else in `.env.example` is optional.
5. Optional: `NEXT_PUBLIC_APP_URL` (absolute site URL for Open Graph tags), `FIRECRAWL_API_KEY`, Sentry and Inngest production keys.

Run it (three terminals):

```bash
npx convex dev
npx inngest-cli@latest dev
npm run dev
```

Open http://localhost:3000. If a required public variable is missing, the app shows a setup screen listing what to add instead of crashing.

## Scripts

| Script                 | What it does                         |
| ---------------------- | ------------------------------------ |
| `npm run dev`          | Next.js dev server                   |
| `npm run build`        | Production build                     |
| `npm run start`        | Serve the production build           |
| `npm run convex`       | Convex dev deployment + codegen      |
| `npm run typecheck`    | `tsc --noEmit`                       |
| `npm run lint`         | ESLint                               |
| `npm run check`        | Typecheck + lint                     |
| `npm run format`       | Prettier (with Tailwind class order) |

## Keyboard shortcuts

<kbd>⌘</kbd> is <kbd>Ctrl</kbd> on Windows and Linux.

| Where     | Shortcut                       | Action                          |
| --------- | ------------------------------ | ------------------------------- |
| Dashboard | <kbd>⌘K</kbd>                  | Command palette (jump to project) |
| Dashboard | <kbd>⌘J</kbd>                  | New blank project               |
| Dashboard | <kbd>⌘⇧J</kbd>                 | Generate a project from a prompt |
| Dashboard | <kbd>⌘I</kbd>                  | Import from GitHub              |
| Anywhere  | <kbd>⌘,</kbd>                  | Models & API keys               |
| Editor    | <kbd>Tab</kbd>                 | Accept inline suggestion        |
| Editor    | <kbd>⌘K</kbd>                  | Quick edit the selection        |
| Editor    | <kbd>⌘S</kbd>                  | Save (files autosave)           |
| IDE       | <kbd>⌘L</kbd>                  | Focus the agent chat            |

## Screenshots

_Coming soon: dashboard, IDE with agent chat, live preview, settings._

## Design

The UI follows [`DESIGN.md`](DESIGN.md): a dark graphite "instrument panel" with an ember accent for your actions and a teal accent reserved for anything the AI wrote.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui · Convex · Clerk · Inngest · Vercel AI SDK · CodeMirror 6 · WebContainers · xterm.js · Sentry
