# Flint roadmap

What we're building next, in order. Tick an item when its PR is merged, and add the PR number.

## Now (PR #30)

- [ ] **The agent checks its own work.** It finished with type errors it had caused.
  - Done when: a run gets the new type errors in what it changed, on main and on branches, and fixes them before its reply shows.
- [ ] **The agent sees the preview.** It changed a page without knowing how it looks.
  - Done when: a `viewPreview` tool returns a screenshot, console errors and visible text, and the thread shows the screenshot.
- [ ] **Preview for a thread branch.** The preview only ran main.
  - Done when: both layouts can switch between main and a branch, and both keep running.
- [ ] **Environment variables** for the preview, commands and deploys, encrypted at rest and redacted from the agent's output.
- [ ] **Start a thread from a GitHub issue**, whose pull request closes it.
- [ ] **Format document and format on save** (Prettier), and **Vim mode**.
- [ ] **Live terminal output per branch.**
- [ ] **Clearer budget stops** on the board and in the thread.
- [ ] **Voice input** in the composer.
- [ ] **README** covers deploys, MCP, slash commands and skills, themes, folder sync and thread branches.

## Later

Nothing planned yet.

## Done (PR #29)

- [x] **Commands on thread branches.** Branch threads can't run anything, because the page's one container holds main's files, so parallel agents can't test their own work.
  - Done when: `runCommand` works on a branch thread, runs against that branch's files, and never changes what main's preview shows.
- [x] **"Agent finished" notifications.** Runs continue in the background, but nothing says when one finishes, fails or needs an answer.
  - Done when: an opt-in browser notification opens the right thread, and the tab title shows a count while the tab is hidden.
- [x] **Approval for shell commands.** MCP tools can ask before running; `runCommand` can't.
  - Done when: a setting offers Always ask, Allow list and Auto, and the approval card is the one MCP tools use.
- [x] **Hard spending limit.** The monthly budget only warns.
  - Done when: an optional "Stop runs at 100%" refuses new runs and stops a running one between steps, with a message that says why.
- [x] **Web search for the agent.** It can only read URLs it already has.
  - Done when: a `searchWeb` tool returns titles, URLs and snippets in every mode, and is absent when Firecrawl isn't configured.

## Done (PR #28)

- [x] **Agent memory.** Summarise older messages instead of dropping them, keep what a stopped or failed reply already did, and add `/compact`.
- [x] **Preview.** Pick an element and ask the agent to change it, phone / tablet / desktop widths, a URL bar with back and forward, and a Console tab.
- [x] **Code intelligence (TypeScript and JavaScript).** Error squiggles, type-aware completions, hover types, go to definition, find references, and live errors in the Problems panel.
