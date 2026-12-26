<p>
  <img src="public/logo-wordmark.svg" alt="Flint" height="40" />
</p>

[![License: MIT](https://img.shields.io/badge/license-MIT-black.svg)](LICENSE) [![GitHub](https://img.shields.io/badge/GitHub-rizonkumar%2Fastra-black?logo=github)](https://github.com/rizonkumar/astra)

**Flint is an open source AI code editor and coding agent that runs in your browser and works with any model.** Describe a change and the agent plans it, edits your files, runs the app and fixes what breaks. Or open the editor and work alongside it. Start free on Gemini, bring your own OpenAI / Claude / Grok / Groq / DeepSeek / OpenRouter key, or run fully local with Ollama.

## Features

### Two layouts, one project

Switch with <kbd>⌘⇧E</kbd>. Flint remembers which one you prefer.

- **Agent layout** (`/agent`): threads across all your projects, a timeline with a live plan checklist and a collapsible work log, and a **Changes** panel with a diff of every file the run touched. Keep or revert each file, or the whole run (checkpoints).
- **Editor layout**: a full IDE with the agent docked on the right.

### The agent

- **Agent / Ask / Plan modes** (<kbd>⇧Tab</kbd> cycles): Agent mode can create, edit, rename and delete files; Ask mode can only read; Plan mode reads the code and proposes a plan (steps and files) with a **Build** button that hands it to Agent mode.
- **Checks its own work**: when it finishes, Flint checks the types of what it changed, and your ESLint rules when the preview or a terminal is running, and hands it only the errors those changes brought in, before you see the reply. It can also open a page of the running app, where it gets a screenshot, the console errors and the visible text, and can click, type and submit forms.
- **Thread branches**: start a thread on a branch of its own and several agents can work on one project at once. Each branch has its own files, packages, terminal tab and preview; review it, then merge it into main or open a pull request. Where main changed the same lines, you pick what to keep or edit the result.
- **Start from a GitHub issue**: pick an open issue and the agent works on it on a new branch. The pull request closes the issue.
- **Start from Figma**: paste a link to a frame, for a new project or in a message. The agent gets a picture of the frame and an outline of its layout, sizes, colours and text, and can save its images and icons as files. Each person uses their own Figma token, saved encrypted in Settings → Providers. It needs one scope, `file_content:read`. On a thread branch, which holds text files only, icons can be saved but photos can't.
- **Pull requests**: a thread shows its pull request's checks and review comments, and one click hands what failed to the agent. The fix goes to the same pull request.
- **Review a pull request**: pick an open one and the agent reads it and drafts comments on its lines. Edit or drop them, then choose which ones to post to GitHub. Start it from the new thread page or either command palette.
- **Find your way in a long thread**: <kbd>⌘F</kbd> finds text in your prompts and the agent's replies, older ones that weren't loaded yet too (work logs are left out). The thin rail at the thread's left edge lists your prompts to jump to. On touch, both are in the thread's menu.
- **Keep threads in order**: select several in the sidebar (<kbd>⌘</kbd> or <kbd>⇧</kbd> click, or **Select** in a row's menu) to pin, archive or delete them together, with one Undo. A thread with a message you haven't sent is marked **Draft**.
- **Take a thread along**: copy or download it as Markdown, from its menu. It has the prompts and replies with names and times, no tool output, and the secrets Flint recognises are taken out.
- **Fork a thread**: continue from any message in a new thread. The original stays as it is.
- **Edit an earlier prompt**: change one of your prompts in place, with its attachments, and send it. That makes a new thread from that point; the original, its replies and its file changes stay.
- **Diagrams**: a `mermaid` block in a reply, a Markdown preview or a shared thread shows as a diagram in your theme's greys, with its source, copy and a larger view to zoom. On a phone it keeps a readable size and scrolls sideways. It is drawn in your browser and shown as an image, so it can't run anything. One that would load pictures or styles from elsewhere shows its source.
- **Math**: formulas between `$$`, `\( \)` or `\[ \]`, and `$…$` where it clearly is one, show as math in replies, Markdown previews and shared threads. Prices and code stay as they are. Copying a formula gives its source.
- **Where a run is**: one line above the composer says how long a run has been going and which step it is on, with its plan and a jump to the latest.
- **Read aloud**: have a reply read by your device's own voices, with pause and stop. Code and diagrams are named, not read. It shows only where the browser has such voices, and the text isn't sent anywhere.
- **Activity**: the runs that finished, failed, need you or reached the budget while you were away, scheduled ones too. A click opens the thread at that place. What you have read is kept in your browser.
- **Review changes**: diffs mark the words that changed inside a line, and can be shown side by side when the panel is wide enough. Tick off files as **Viewed**: they fold, the panel counts them, and a file that changes again is unticked by itself. The ticks are kept in your browser.
- **Comment on the diff**: leave comments on lines in the Changes panel and send them to the agent together.
- **Try two models**: give one task to two models at once, each on its own branch. Compare the results, the time and the cost, then keep one.
- **Schedules**: run a task every day, on weekdays or every week. Each run gets its own branch and can end in a pull request. Commands in it only run while Flint is open in a browser. When one fails, it says why, with a button to what fixes it.
- **Runs commands**: it runs `npm install`, tests and builds in your browser's WebContainer terminal, reads the output and iterates until they pass. Any open Editor or Agent tab can run them: the container boots in the background on the first command, no Preview needed. The editor's Output tab (Terminal in the Agent layout) shows the output live, with a tab per branch. In Settings → Agent you choose whether commands run at once, only from an allow list, or after you approve each one.
- **Fix with agent**: one click on a failing command or preview error hands it to the agent.
- **Context**: @-mention files, attach your editor selection, pick an element in the preview, or paste screenshots and mockups. Vision models see them.
- **Finds code by meaning**: when the project has an index (see [Search by meaning](#search-by-meaning)), the agent can look for what code does, not only for words.
- **Voice input**: dictate into the composer, in browsers with speech recognition.
- **Slash commands and skills**: type <kbd>/</kbd> for the built-in commands (`/compact`, for example) and your own, saved in settings or kept with the project in `.flint/commands`, `.claude/commands` or `.cursor/commands`.
- **MCP servers**: connect tools such as GitHub, Linear or your own server in settings, and decide per server whether a call needs your approval.
- **Install as an app**: Flint installs with its own window and icon (Settings → About, or your browser's menu).
- **Helpers**: on a big task the agent can hand parts to helpers, each with a context of its own, so the thread's stays small. Several can research at the same time; ones that edit files work one after the other. You see what each did, reported and cost. See [Helpers](#helpers).
- **Web search**: with a Firecrawl key the agent can search the web and read pages.
- **Project rules**: `.flint/rules.md`, `AGENTS.md` or `CLAUDE.md` are loaded into every run. When you correct the agent, it can offer to keep that as a rule in `.flint/rules.md`; nothing is saved until you say yes.
- **Background runs**: runs go through Inngest, so they keep going when you close the tab. They can be stopped or retried, each one shows its token and cost usage, and a notification can tell you when one finishes or needs an answer, also while Flint is closed if Web Push is set up. A monthly budget can warn you or stop runs.
- **Slack and Discord**: get a message in a channel when a run finishes, stops with an error, reaches the budget or needs an answer or approval. Paste an incoming webhook address in Settings → Agent, then choose the events and projects. Scheduled tasks are included by default, and a webhook can also be limited to them. A message has the thread's title, the project's name, what happened and a link, never code, prompts or replies. The address is stored encrypted, and you only get messages about your own runs.

### The editor

- **CodeMirror 6**: languages load on demand, plus split editor (<kbd>⌘\\</kbd>), pinned and preview tabs, breadcrumbs with a symbol outline, and zen mode. Drag tabs to reorder them, move them to the other side, or drop one on the right half of the editor to split it. With no file open, the editor lists your recent files and what the agent changed last.
- **Code intelligence**: errors, completions, hover types, go to definition (<kbd>F12</kbd>), find references, rename in every file (<kbd>F2</kbd>), quick fixes (<kbd>⌘⌥.</kbd>) and tidy imports, for TypeScript and JavaScript. **Peek** shows a definition (<kbd>⌥F12</kbd>) or every reference (<kbd>⇧F12</kbd>) under the line you are on, without leaving it. **Go to symbol** (<kbd>⌘⇧O</kbd>, or `#` in quick open) finds functions, components, classes and types in every file, also on the branch you are viewing.
- **Outline**: the functions, types, CSS rules or headings of the open file, in the sidebar. It marks where the cursor is, narrows down as you type, and a click goes there.
- **Check all files**: finds type errors in files nobody opened, from the Problems panel or <kbd>⌘⇧P</kbd>. It runs in the background only when you ask, on main or the branch you are viewing, and says when it is out of date. The panel can be narrowed to some text, to errors, or to the open file. Packages' types count once they are installed in the browser.
- **CSS and Tailwind**: colour swatches, mistakes marked in CSS, and Tailwind class suggestions with the CSS behind each class, from your project's own theme. Unknown classes are marked on Tailwind v4; with a v3 config or plugins you get suggestions only.
- **ESLint**: your project's own rules and plugins, in the editor and the Problems panel, with their fixes. It runs once the project's packages are installed in the browser.
- **Sticky scroll**: the lines that open the function or class you are in stay at the top. Click one to go there. Switch it off in Settings → Editor.
- **Bookmarks**: click a line number to mark its line, go to the next or previous mark in any file, and list them all with <kbd>⌘K</kbd> <kbd>L</kbd>. Marks follow the text as it changes. They are yours alone, kept in your browser per project and per branch.
- **Markdown preview**: a README or doc rendered next to its source, following what you type and scroll.
- **Pictures and tables**: images open with zoom, their size and a checkerboard behind transparency. An SVG shows next to its source, only ever as an image. CSV and TSV open as a table that sorts, up to 20,000 rows, with a switch to the source.
- **JSON as a tree**, next to its source: fold it by value or level, filter by key or value, copy a value or its path, and click to go to its line. Comments and trailing commas are fine. It keeps the last readable tree while you type, and shows up to 50,000 values.
- **Back and forward**: <kbd>⌥[</kbd> returns to where the cursor was before a jump, also in another file, and <kbd>⌥]</kbd> goes on again. The places follow the text as it changes.
- **Quick text changes**: sort, join or deduplicate the selected lines, and turn a name into camelCase, snake_case, kebab-case, upper or lower case, all from the command palette and undone in one step.
- **Compare with the clipboard**: see how copied text differs from the file, or from what is selected in it, before you replace it.
- **Formatting**: Prettier with your project's config, on demand (<kbd>⇧⌥F</kbd>) or on save.
- **Vim mode**, and themes for the whole app, each with a high contrast version (Settings → Appearance, or from your system).
- **AI in the editor**: inline ghost-text suggestions, plus <kbd>⌘K</kbd> quick edit shown as an inline diff that you accept or reject per change. After a rename, Tab jumps to the next match.
- **Composer**: what you type and attach is kept per thread across reloads. Attach images, text and code files and PDFs (read by Gemini, Claude and OpenAI models). A message takes five; Flint offers to add any more to a project folder you pick and to mention them, with Undo. Follow-ups queued during a run are held on the server and sent when it ends, even with the tab closed.
- **Workbench**:
  - <kbd>⌘P</kbd> quick open and <kbd>⌘⇧P</kbd> command palette, with the commands you used last on top
  - <kbd>⌘⇧F</kbd> project search and replace (Convex full-text index), or **By meaning**: ask "where do we handle payments?" and get the closest code by file, with weaker matches folded away. It says so when nothing is a good match
  - go to line, editor preferences and a shortcuts sheet
- **Activity bar**: Explorer (open editors, indent guides, compact folders, agent-change markers, drag-and-drop, uploads, a filter by name (<kbd>⌥F</kbd> in the tree), and selecting several files to move, delete or add to the message together), Search, Source Control, Tests, History, Agent.
- **Tests panel**: run the project's tests in your browser, all of them, one file or one test, and hand a failure to the agent. Works with Vitest, Jest and `node --test`.
- **Test coverage**: "Run with coverage" shows the total and each file, least covered first, and marks covered, partly covered and uncovered lines in the editor. Marks go stale when you edit the file. In the browser, Vitest needs `@vitest/coverage-istanbul` (its V8 provider can't measure there); Flint offers to add the matching version. Jest needs nothing more. `node --test` uses Node's own coverage, which the browser container doesn't support.
- **Write tests for this file**: from the coverage list, the editor menu, the command palette or the explorer, hands the agent the file, its uncovered lines, your test runner and a test to follow.
- **Who changed each line**: switch it on from the command palette or the editor menu. The file history names people too.
- **Live preview and terminal** in a WebContainer, with configurable install and dev commands and a console. Switch the preview between main and any open thread branch. Show the app at a phone's or tablet's size, either way up, or type or drag any other size; your browser remembers it.
- **In the terminal**: <kbd>⌘F</kbd> finds text, and <kbd>⌘</kbd> click opens a web address in a new tab, a file such as `src/a.ts:12:5` at that line on the terminal's branch, or your running app in the preview. Nothing opens by itself. Copy or clear everything with one button.
- **Visual editing**: select an element in the preview and change its text, colours, type, spacing, corners and alignment. You see it at once, and saving writes the smallest edit to the source, with no model call: Tailwind classes, the element's CSS rule or an inline style. Works for React (Vite and Next.js) and plain HTML; what it can't change safely it explains and hands to the agent. The panel can be resized and its sections fold.
- **Requests and storage**: the bottom panel's Network tab lists what the app in the preview asks for with `fetch` and `XMLHttpRequest`, with headers, bodies and times. Copy a request as cURL, or hand a failed one to the agent; tokens and cookies are hidden first. The Storage tab shows, changes and clears its local storage, session storage and cookies, with undo. Both are also under the preview in the Agent layout.
- **Packages**: see what `package.json` asks for and what npm has now, then add, change, update or remove packages from the project menu or the command palette. The preview installs a changed `package.json` by itself, also when you or the agent edit the file. npm, pnpm and Yarn 1 lock files are kept in step; for others Flint says which command to run.
- **Page check**: finds accessibility and speed problems on the page in the preview, shows you where they are and hands them to the agent.
- **Project pictures**: each project's card on the dashboard shows its page, as the last preview of the main files had it. Only people in the project see it, and the card's menu removes it or turns pictures off.

### Projects

- **Start from**: a blank project, a starter template (Vite + React, Next.js, Express, static), a prompt, a Figma frame, or a GitHub repository.
- **Pinned projects**: keep projects at the top of your dashboard and project switcher, from a card's menu. Only you see your pins, also in projects shared with you.
- **Source control**:
  - connect a GitHub repository or create one; files that can hold secrets, such as `.env`, stay out until you stage them
  - see changes with diffs, then commit and push, with AI-written commit messages; the tab you pushed or pulled from says when it is done, with a link to the commit or the files left to merge, wherever you are in Flint
  - pull, and merge conflicts side by side, part by part
  - switch branches and view history
- **Folder sync**: keep a project in step with a folder on your computer, in both directions (Chrome and Edge).
- **Environment variables**: stored encrypted, given to the preview, terminals and the agent's commands. The agent's commands get a stand-in for a database address, so changes to your data always go through your approval. Their values are hidden from the model and never go to GitHub, shared links or exports.
- **Databases**: connect your own Supabase or Neon database, and the agent can build apps that keep their data. It reads tables and rows by itself, and shows you the SQL of every change to approve before it runs. Changes run whole or not at all and are kept as migration files. The Database tab shows the rows: sort and filter them, copy a value or a row, and save up to 10,000 rows as CSV. Only the owner can use it.
- **Deploy** to Vercel or Netlify with your own token. Environment variables go along only if you switch that on. When a deploy fails, you see why and the part of the build log around the error, with secrets removed. **Fix with agent** hands both to the agent, and you can deploy again with the same settings once it is done.
- **File history**: versions are saved on every save and agent edit, with a diff against the current file and restore.
- **Keyboard and screen readers**: lists are one Tab stop with arrow keys inside, focus keeps its place when a row, dialog or message goes away, <kbd>⌥T</kbd> goes to the messages in the corner, also from an open dialog, and runs are announced when they start, end or need you. In the composer <kbd>⇧Tab</kbd> changes the mode; press <kbd>Esc</kbd> first to move back with it.
- **Working together**: invite people with a link, to view or to edit. You see who is there and which file they have open, with their cursor in the file you share, and edits to one file at the same time are merged. Each person's agent runs use their own keys and budget; GitHub, deploys, environment variables, the database and schedules stay with the owner.
- **Recently deleted**: deleted projects, threads, files and folders can be restored for 30 days (files keep their history), and reverting the agent's changes can be undone. What can be undone happens at once, with an Undo for ten seconds; Flint only asks first when there is no way back.
- **Your account**: Settings shows how many projects and how much storage you use. One confirmed action there deletes your projects, threads, files, keys and the account.
- **Share links**: a read-only public link to a project, with "Clone to my projects". Its README and other Markdown files show rendered, with a switch to the source. The usual HTML in them shows too, and nothing loads from other sites. `.env` files, keys and other secrets are left out of both.
- **Share a thread**: the project's owner can make a public, read-only page of one thread from its menu: prompts, replies, plans, a short work log and the changed files' diffs. It is a snapshot, so later messages stay private until you choose **Update link**, and turning the link off stops it at once. Secret files, attachments, command output, database rows and tool results are never on the page, and the keys, passwords and environment variable values Flint recognises are taken out of the text.

### Any model

Pick separate models for the agent and for autocomplete. A backup model (**Settings → Models**, off by default) can take over when the agent's model is down. Keys you add are encrypted (AES-256-GCM) on the server before they're stored. Local Ollama models are found automatically.

## Models

| Provider   | Key                            | Notes                                            |
| ---------- | ------------------------------ | ------------------------------------------------ |
| Gemini     | `GOOGLE_GENERATIVE_AI_API_KEY` | Default. Free tier works for chat + completions. |
| OpenAI     | `OPENAI_API_KEY`               |                                                  |
| Claude     | `ANTHROPIC_API_KEY`            |                                                  |
| Grok       | `XAI_API_KEY`                  |                                                  |
| Groq       | `GROQ_API_KEY`                 | Free tier, very fast open models.                |
| DeepSeek   | `DEEPSEEK_API_KEY`             |                                                  |
| OpenRouter | `OPENROUTER_API_KEY`           | Any model on OpenRouter.                         |
| Ollama     | `OLLAMA_BASE_URL` (no key)     | Local models, discovered at runtime.             |

Everyone brings their own keys. Flint asks for one the first time it needs it, and **Settings → Providers** (<kbd>⌘,</kbd>) has them all. Keys in `.env.local` are used in development only: a production deployment ignores them, so visitors can't spend yours. If you want to pay for everyone who signs in, for example on a private deployment, set `FLINT_SHARED_KEYS=1` on the server. A user's own key always takes priority.

### Helpers

The agent starts a helper by itself, and only when a task is big enough. A research helper can only read; a work helper edits the same files and branch as the run, so its changes are reviewed and reverted with the rest. Helpers follow the run's rules: command, MCP and database approvals, limits on commands, and the budget. They can't start helpers or ask you questions, and a research helper leaves out anything that needs your approval. Stopping the run stops them. A shared thread shows only their titles and how they ended.

- **Limits**: 6 helpers per reply, 3 researching at once (1 on a local model), and 20 model calls and 40 tool calls each. They are constants in `src/features/conversations/lib/helpers.ts`.
- **Model**: helpers use the agent's model unless you pick another in **Settings → Models**, where you can also turn them off. If that model is down, they go on with the agent's. If the agent's model is down, the whole run switches to the backup, still at most once. While you compare two models, each uses its own for its helpers.
- Small local models (under 8B) never get helpers. In Ask and Plan mode helpers only research.

### Backup model

When the agent's model is down, overloaded, rate limited or out of credit, the run goes on with the backup from where it was, at most once per run. A model that doesn't answer gets three tries within a few seconds first, so a short hiccup changes nothing. Without a backup Flint keeps trying for a minute or two. Either way the thread says that the model isn't answering and that it is trying again. The thread says what it switched to and why, usage is counted for each model, and the model picked for the next message stays the same. Flint doesn't switch for a rejected or missing key, a bad request, a stopped run or a used-up budget, nor while you compare two models. It says so when the backup can't take over: no tool calling, images or PDFs it can't read, or a thread too long for it.

### Ollama

Ollama requests come from the Flint **server**, not your browser. Pull a model first, e.g. `ollama pull qwen2.5-coder`.

- **Flint running locally**: start `ollama serve` and it just works (default `http://localhost:11434`).
- **Tools**: Agent and Plan mode need a model that can call tools (Ollama reports this; e.g. `qwen2.5-coder`, `llama3.2`, `gemma4`). Models without it work in Ask mode only. Small models (≈3B) call tools unreliably; Flint repairs common slips, but a 7B+ coder model works much better.
- **Context**: Flint asks Ollama for a 16k-token context window (Ollama's own default of 4k cuts off the agent's instructions). Set `OLLAMA_NUM_CTX` to change it.
- **Hosted Flint** (e.g. on Vercel): the server can't reach `localhost` on your laptop. Expose Ollama through a tunnel and paste the public HTTPS URL as the Ollama URL in **Settings → Local models**:

  ```bash
  ollama serve
  cloudflared tunnel --url http://localhost:11434 --http-host-header localhost:11434
  # or: ngrok http 11434 --host-header=localhost:11434
  ```

  Anyone with the tunnel URL can use your Ollama, so stop the tunnel when you're done.

### Search by meaning

Off until a project's owner turns it on: Search panel (<kbd>⌘⇧F</kbd>) → **By meaning** → **Set up**. Flint counts the code and shows what each model would cost before anything is sent.

| Provider   | Models                                                             |
| ---------- | ------------------------------------------------------------------ |
| Gemini     | `gemini-embedding-2`                                               |
| OpenAI     | `text-embedding-3-small`, `text-embedding-3-large`                 |
| OpenRouter | `openai/text-embedding-3-small`, `google/gemini-embedding-2`       |
| Ollama     | `embeddinggemma`, `qwen3-embedding`, `nomic-embed-text` (all free) |

- **What is sent**: the project's code, in pieces, to the provider you pick, with the owner's key. Files that can hold secrets, lockfiles, generated, binary and very large files are left out, and so are the values of the project's environment variables. The index keeps vectors and hashes, not code.
- **After edits** only the pieces that changed are sent again, in the background, usually within five minutes. Saving a file never waits for it.
- **Searching** uses the key of whoever searches, also for the agent's runs. Each question costs a fraction of a cent. All of it counts in usage and the monthly budget.
- **Thread branches**: the index covers main. Files a branch changed show the branch's text, and only where that part is unchanged.
- **Good or weak**: a result counts as a match when it is clearly closer than code gets to a few fixed questions no project answers (`src/lib/code-index/closeness.ts`). Those are sent to the model along with the first question after the server starts.
- **Switching model** builds a new index; two models' vectors can't be compared.
- **Limits**: 10,000 pieces of code per project (`FLINT_MAX_INDEX_PIECES`). The index doesn't count towards anyone's storage. It is deleted with the file or project, or with **Turn off and delete**.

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
  Convex[(Convex<br/>projects · files · threads · checkpoints<br/>versions · commands · settings)]
  Inngest[[Inngest<br/>agent runs · git sync · titles]]
  Models{{Gemini · OpenAI · Claude · Grok<br/>Groq · DeepSeek · OpenRouter · Ollama}}
  GitHub[(GitHub)]

  UI <-->|realtime queries| Convex
  UI --> API
  UI --> WC
  WC -.->|agent commands| Convex
  UI --- Clerk
  API --> AI --> Models
  API -->|events| Inngest
  Inngest --> AI
  Inngest -->|internal key| Convex
  Inngest --> GitHub
  API --- Clerk
```

- **Convex** stores everything and pushes changes to the UI in real time. Browser calls are authorized with the Clerk JWT; trusted server code uses a shared internal key.
- **Inngest** runs long jobs (agent runs, GitHub push/pull, conversation titles, indexing code) outside the request, with retries and cancellation. When the agent runs a shell command, checks types or looks at the preview, the run waits for an event that an open tab sends once it has done the work.
- **Route handlers** resolve the user's model and key, then call the AI SDK for completions, quick edits and model listing.
- **Pages** load only what they show. Dialogs (`src/components/lazy-dialog.tsx`), the code editor and the preview load once the page has settled or when they are first opened, and query results keep their objects where nothing changed (`src/hooks/use-shared.ts`), so a long thread or a large project renders only what is new.

## Setup

### Run locally with no accounts

Try everything on one machine without a Clerk or Convex account. A local Convex backend stores your data, and a **dev-only** sign-in makes you "Local developer":

```bash
npm ci
CONVEX_AGENT_MODE=anonymous npx convex dev --once   # creates the local deployment + .env.local
npm run dev:auth-setup                               # dev sign-in keys + secrets + INNGEST_DEV=1 (.env.local and Convex)
npm run dev:local                                    # local Convex backend + Next.js + Inngest dev server
```

Open http://localhost:3000 (the Inngest dashboard is on http://localhost:8288). `dev:local` runs the Inngest dev server from the `inngest-cli` devDependency, whose binary is fetched by an install script; `package.json` allows it under `allowScripts`. If `node_modules/.bin/inngest` is missing, run `npm install-scripts approve inngest-cli && npm rebuild inngest-cli`.

For models, add a key in **Settings → Providers** or run [Ollama](#ollama). With no cloud key, Flint picks the largest installed Ollama model that can call tools and fits in memory as the default (pull one first, e.g. `ollama pull qwen2.5-coder`).

Local mode is for development only: it signs **everyone** who can reach the dev server in as the same user. It only turns on when `FLINT_DEV_AUTH=1` / `NEXT_PUBLIC_FLINT_DEV_AUTH=1` are set, Clerk keys are absent, the request is addressed to `localhost`, and `NODE_ENV` isn't `production` (production builds ignore it and `/api/dev-auth/token` returns 404). Connecting GitHub needs Clerk; public imports work with `GITHUB_TOKEN`.

### Full setup (Clerk + Convex cloud)

Requirements: Node.js 20.9+, a [Convex](https://dashboard.convex.dev) project, a [Clerk](https://dashboard.clerk.com) app, and at least one model (a free [Gemini key](https://aistudio.google.com/apikey) or Ollama).

```bash
npm ci
cp .env.example .env.local
```

1. **Convex** — `npx convex dev` logs you in, creates a deployment and fills `CONVEX_DEPLOYMENT` and `NEXT_PUBLIC_CONVEX_URL`.
2. **Clerk** — copy the publishable and secret keys. Create a JWT template named `convex` and set `CLERK_JWT_ISSUER_DOMAIN` (in `.env.local` **and** the Convex dashboard). Enable GitHub as a social connection with the `repo` scope for Source Control and imports.
3. **Secrets** — generate both and set `FLINT_CONVEX_INTERNAL_KEY` in the Convex dashboard too:
   ```bash
   openssl rand -hex 32     # FLINT_CONVEX_INTERNAL_KEY
   openssl rand -base64 32  # FLINT_ENCRYPTION_KEY
   ```
4. **Models** — for development, set `GOOGLE_GENERATIVE_AI_API_KEY` and/or `OLLAMA_BASE_URL`, or add keys in the app. Everything else in `.env.example` is optional.
5. Optional: `NEXT_PUBLIC_APP_URL` (absolute site URL for Open Graph tags and links in Slack and Discord messages), `FIRECRAWL_API_KEY`, Sentry and Inngest production keys.
6. Optional: notifications while Flint is closed. Without these keys they only come while a Flint tab is open. Generate a pair once and give it to Convex:
   ```bash
   npx web-push generate-vapid-keys
   npx convex env set VAPID_PUBLIC_KEY <public key>
   npx convex env set VAPID_PRIVATE_KEY <private key>
   npx convex env set VAPID_SUBJECT mailto:you@example.com
   ```

Run it (three terminals):

```bash
npx convex dev
npx inngest dev -u http://localhost:3000/api/inngest --no-discovery
npm run dev
```

Open http://localhost:3000. If a required public variable is missing, the app shows a setup screen listing what to add instead of crashing.

### Before you open it to the public

- **Limits.** Each person can have 100 projects and 500 MB of files. Change that with `FLINT_MAX_PROJECTS` and `FLINT_MAX_STORAGE_MB` in the **Convex** dashboard's environment variables. Rate limits are kept in Convex, so they hold however many servers run Flint. A deployment that already has projects should measure them once: `npx convex run storage:measureChanged '{"since":0}'`.
- **Search by meaning.** An index can have 10,000 pieces of code per project, about 80 MB in Convex. Change that with `FLINT_MAX_INDEX_PIECES` in the Convex environment variables. It isn't part of a person's storage limit.
- **Databases.** People can only connect hosts of Supabase and Neon. To allow others, list them in `FLINT_DATABASE_HOSTS`. Leave out addresses inside your own network.
- **Legal pages.** `/privacy` and `/terms` are drafts that describe what Flint does with data. Have a lawyer check them, and set `FLINT_LEGAL_NAME`, `FLINT_LEGAL_EMAIL` and `FLINT_LEGAL_LAW` so they name you.
- **Account deletion.** Turn off "Allow users to delete their accounts" in Clerk. Clerk's own button removes only the sign-in and leaves the data; the one in Flint's settings removes both.
- **Content Security Policy.** [`src/lib/security/csp.ts`](src/lib/security/csp.ts) lists every host a page may talk to. Add a host there before you use a new outside service in the browser. Scripts need the request's nonce, so every page is rendered per request.
- **How far people get.** `npx convex run milestones:report '{"days":30}'` counts who joined, added a key, made a project and got a reply. It stores times only.
- **Feedback.** "Send feedback" in the account menu saves messages in Convex. Read them with `npx convex run feedback:recent` or in the dashboard's `feedback` table.
- **Site address.** Set `NEXT_PUBLIC_APP_URL` before you build: shared links, `robots.txt`, the sitemap and links in Slack and Discord messages use it. Without it those messages have no link.
- **Deploy Convex and the app together** (`npx convex deploy`), because the app calls functions the old backend doesn't have.

## Scripts

| Script                   | What it does                           |
| ------------------------ | -------------------------------------- |
| `npm run dev`            | Next.js dev server                     |
| `npm run build`          | Production build                       |
| `npm run start`          | Serve the production build             |
| `npm run convex`         | Convex dev deployment + codegen        |
| `npm run dev:local`      | Local mode: Convex + Next.js + Inngest |
| `npm run dev:auth-setup` | Dev-only sign-in keys for local mode   |
| `npm run typecheck`      | `tsc --noEmit`                         |
| `npm run lint`           | ESLint                                 |
| `npm run check`          | Typecheck + lint                       |
| `npm run format`         | Prettier (with Tailwind class order)   |
| `npm test`               | Unit and Convex tests (Vitest)         |
| `npm run test:watch`     | Vitest in watch mode                   |
| `npm run test:e2e`       | End-to-end tests (Playwright)          |

## Testing

- **Unit tests** (`tests/unit`) cover pure logic: reply clean-up, tool-call repair, model refs and defaults, time formats, local-folder import rules and small helpers. They run in Node.
- **Convex tests** (`tests/convex`) run the real Convex functions against [`convex-test`](https://docs.convex.dev/testing/convex-test), an in-memory backend: rewinding a thread, the stale-run sweep, the thread board, local import batches and checkpoints. They live outside `convex/` so `convex dev` never pushes them.
- **End-to-end tests** (`tests/e2e`) drive the app in Chromium with Playwright.

```bash
npm test                # unit + Convex, about a second
npm run test:watch

# E2E: start the app first (npm run dev:local), then
npx playwright install chromium   # once
npm run test:e2e
BASE_URL=http://localhost:3001 npm run test:e2e   # another app URL
E2E_OLLAMA=1 npm run test:e2e     # also run the spec that asks llama3.2 a question
E2E_PREVIEW=1 npm run test:e2e    # also run the specs that start a WebContainer (needs internet)
FLINT_TEST_DATABASE_URL=postgres://user:pass@localhost:5432/test npm test   # also run the tests that need a throwaway Postgres
E2E_START_SERVER=1 npm run test:e2e   # let Playwright start `npm run dev` itself
```

E2E specs expect the app in local mode (no sign-in) with Convex on `http://127.0.0.1:3210`; set `E2E_CONVEX_URL` if yours is elsewhere. The database spec also needs `FLINT_TEST_DATABASE_URL`, and `FLINT_DATABASE_HOSTS=localhost` on the app. They create projects named `e2e-…` and delete them afterwards. CI runs typecheck, lint, Prettier, the unit and Convex tests, a production build, and these specs in local mode, without the ones behind `E2E_OLLAMA` and `E2E_PREVIEW`.

## Keyboard shortcuts

<kbd>⌘</kbd> is <kbd>Ctrl</kbd> on Windows and Linux. <kbd>⌘/</kbd> in the IDE lists every shortcut.

| Where     | Shortcut                                  | Action                                |
| --------- | ----------------------------------------- | ------------------------------------- |
| Dashboard | <kbd>⌘K</kbd>                             | Jump to a project                     |
| Dashboard | <kbd>⌘J</kbd>                             | New project (blank or template)       |
| Dashboard | <kbd>⌘⇧J</kbd>                            | Generate a project from a prompt      |
| Dashboard | <kbd>⌘I</kbd>                             | Import from GitHub                    |
| Anywhere  | <kbd>⌘,</kbd>                             | Models and API keys                   |
| IDE       | <kbd>⌘⇧E</kbd>                            | Switch Editor / Agent layout          |
| IDE       | <kbd>⌘P</kbd> / <kbd>⌘⇧P</kbd>            | Quick open / command palette          |
| IDE       | <kbd>⌘⇧F</kbd>                            | Search and replace in the project     |
| IDE       | <kbd>⌃⇧G</kbd>                            | Source control                        |
| IDE       | <kbd>⌘B</kbd> / <kbd>⌘⌥B</kbd>            | Toggle sidebar / agent panel          |
| IDE       | <kbd>⌘L</kbd>                             | Focus the agent composer              |
| IDE       | <kbd>⌘\\</kbd>                            | Split editor                          |
| IDE       | <kbd>⌘K</kbd> <kbd>Z</kbd>                | Zen mode                              |
| IDE       | <kbd>⌘K</kbd> <kbd>←</kbd> / <kbd>→</kbd> | Move the tab left / right             |
| Files     | <kbd>⌘</kbd> / <kbd>⇧</kbd> click         | Add a row / a range to the selection  |
| Files     | <kbd>⇧↑</kbd> / <kbd>⇧↓</kbd>             | Extend the selection                  |
| Files     | <kbd>⌘A</kbd> / <kbd>Esc</kbd>            | Select all visible rows / clear       |
| Files     | <kbd>⌥F</kbd>                             | Filter the tree by name               |
| Files     | <kbd>⌥M</kbd>                             | Move to folder                        |
| Files     | <kbd>⌥A</kbd>                             | Add to agent context                  |
| Editor    | <kbd>Tab</kbd>                            | Accept suggestion / jump to next edit |
| Editor    | <kbd>⌘K</kbd>                             | Quick edit the selection              |
| Editor    | <kbd>⌃G</kbd>                             | Go to line                            |
| Editor    | <kbd>⌘⇧O</kbd>                            | Go to symbol in project               |
| Editor    | <kbd>⌥[</kbd> / <kbd>⌥]</kbd>             | Go back / forward to where you were   |
| Editor    | <kbd>F12</kbd> / <kbd>⌥F12</kbd>          | Go to / peek definition               |
| Editor    | <kbd>⇧F12</kbd> / <kbd>⇧⌥F12</kbd>        | Peek / list references                |
| Editor    | <kbd>⌘K</kbd> <kbd>B</kbd>                | Add or remove a bookmark              |
| Editor    | <kbd>⌘K</kbd> <kbd>↓</kbd> / <kbd>↑</kbd> | Next / previous bookmark              |
| Editor    | <kbd>⌘K</kbd> <kbd>L</kbd>                | List the bookmarks                    |
| Editor    | <kbd>⇧⌥F</kbd>                            | Format document                       |
| Editor    | <kbd>F2</kbd>                             | Rename symbol                         |
| Editor    | <kbd>⌘⌥.</kbd>                            | Quick fix                             |
| Agent     | <kbd>⇧Tab</kbd> / <kbd>⌘.</kbd>           | Cycle Agent / Ask / Plan mode         |
| Agent     | <kbd>⌘⇧.</kbd>                            | Stop the run                          |
| Agent     | <kbd>⌘F</kbd>                             | Find in the thread                    |
| Agent     | <kbd>↑</kbd> / <kbd>↓</kbd>               | Recall earlier prompts                |
| Agent     | <kbd>⌘K</kbd>                             | Search threads, projects and commands |
| Diffs     | <kbd>⌥↑</kbd> / <kbd>⌥↓</kbd>             | Previous / next change                |
| Diffs     | <kbd>⌥⇧↑</kbd> / <kbd>⌥⇧↓</kbd>           | Previous / next changed file          |
| Diffs     | <kbd>⌥V</kbd>                             | Mark the file as viewed               |
| Terminal  | <kbd>⌘F</kbd>                             | Find in the terminal                  |

## Screenshots

**Agent layout**: threads, the messages and the changes to review.

![Agent layout with a thread's changes open for review](docs/screenshots/agent.png)

**Editor layout**: the running app next to the agent.

![Editor layout with the live preview of a dashboard app and the agent beside it](docs/screenshots/preview.png)

![Editor layout with a TypeScript file open](docs/screenshots/editor.png)

**Dashboard**: describe an app, or start from a template, a folder or GitHub.

![Dashboard with the prompt box and starter templates](docs/screenshots/dashboard.png)

## Design

The UI follows [`DESIGN.md`](DESIGN.md): a monochrome instrument panel, so contrast and type carry the hierarchy. The only accent is a teal tint reserved for anything the AI wrote.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS v4 · shadcn/ui · Convex · Clerk · Inngest · Vercel AI SDK · CodeMirror 6 · WebContainers · xterm.js · Sentry

## License

[MIT](LICENSE) © 2026 Rizon Kumar
