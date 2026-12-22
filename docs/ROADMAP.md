# Flint roadmap

What we're building next, in order. Tick an item when its PR is merged, and add the PR number.

## Now (PR #29)

- [ ] **Commands on thread branches.** Branch threads can't run anything, because the page's one container holds main's files, so parallel agents can't test their own work.
  - Done when: `runCommand` works on a branch thread, runs against that branch's files, and never changes what main's preview shows.
- [ ] **"Agent finished" notifications.** Runs continue in the background, but nothing says when one finishes, fails or needs an answer.
  - Done when: an opt-in browser notification opens the right thread, and the tab title shows a count while the tab is hidden.
- [ ] **Approval for shell commands.** MCP tools can ask before running; `runCommand` can't.
  - Done when: a setting offers Always ask, Allow list and Auto, and the approval card is the one MCP tools use.
- [ ] **Hard spending limit.** The monthly budget only warns.
  - Done when: an optional "Stop runs at 100%" refuses new runs and stops a running one between steps, with a message that says why.
- [ ] **Web search for the agent.** It can only read URLs it already has.
  - Done when: a `searchWeb` tool returns titles, URLs and snippets in every mode, and is absent when Firecrawl isn't configured.

## Later

- [ ] Format document and format on save (Prettier).
- [ ] Start a thread from a GitHub issue.
- [ ] Voice input in the composer.
- [ ] README: cover deploys, MCP, slash commands and skills, themes, folder sync and thread branches.

## Done (PR #28)

- [x] **Agent memory.** Summarise older messages instead of dropping them, keep what a stopped or failed reply already did, and add `/compact`.
- [x] **Preview.** Pick an element and ask the agent to change it, phone / tablet / desktop widths, a URL bar with back and forward, and a Console tab.
- [x] **Code intelligence (TypeScript and JavaScript).** Error squiggles, type-aware completions, hover types, go to definition, find references, and live errors in the Problems panel.
