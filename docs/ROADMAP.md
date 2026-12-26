# Flint roadmap

What we're building next, in order. Tick an item when its PR is merged, and move it under that PR.

## Later

- [ ] **Commands without an open tab.** Scheduled and background runs can only run commands while Flint is open in a browser. A hosted sandbox would lift that, at a cost per run.
- [ ] **A lawyer's check of the privacy policy and terms.** Both pages are drafts, and need the owner's name, email and country set before a public launch.

## Done (PR #59)

- [x] **A database view to work with.** Sort, filter, copy a value or a row, and save the rows as CSV.
- [x] **Network and Storage in the Agent layout**, next to Console under the preview.
- [x] **Problems can be narrowed down** by text, to errors, or to the open file.
- [x] **An outline of the open file** in the sidebar, which follows the cursor.

## Done (PR #58)

- [x] **Back and forward between places in the code**, also across files, branches and both sides of a split.
- [x] **Change lines and case, and compare with the clipboard**, from the command palette.
- [x] **The editor fits a tablet.** A split makes room for itself, tabs stay readable beside the agent, and Code and Preview are always in reach.
- [x] **Long replies are easier to read.** Wide tables, code and formulas fade on the side that has more, and a long path keeps the file's name.
- [x] **Works better without a mouse.** Tab skips hidden panels, focus is easy to see, and a screen reader hears the words that are on the screen.
- [x] **Several browser tabs get along.** One no longer undoes another's settings, open files or review comments.
- [x] **Nothing stays busy for good.** A push, pull, import or deploy whose job died ends as failed, and can be started again.
- [x] **Your text and files stay as they are.** Escape in a Chinese, Japanese or Korean input method keeps what you typed, and files with other encodings or a byte order mark survive a pull and folder sync.
- [x] **Plain type mistakes show at once**, before the packages' types are there.
- [x] **Branches merge where they got stuck**: a file in place of a folder, or an image in place of a file.
- [x] **See the app's requests and what it stores.** Network and Storage sit next to Console, with secrets hidden and a failed request one click from the agent.
- [x] **Packages without the terminal.** Find, add, update and remove npm packages; the lock file follows and the preview installs what changed.
- [x] **More help while typing.** Parameter hints, colour swatches with a picker, Emmet, tags renamed in pairs, a symbol's other uses, and suggestions for import paths.
- [x] **Files follow the project's `.editorconfig`**, and saving can trim spaces.
- [x] **Quote a reply, and insert its code at the cursor.** A finished thread can be marked as unread.

## Done (PR #57)

- [x] **The keyboard keeps its place.** When a row, dialog or message goes away, focus moves to what is next to it, and messages in the corner can be reached from an open dialog.
- [x] **Undo instead of a question** for everything that has a way back. What hasn't asks once, in one kind of dialog that names the action.
- [x] **One way of saying and showing things**: the same words, numbers, dates, empty lists, failures and icon buttons everywhere. The rules are in DESIGN.md §7.1.
- [x] **Faster to open and to stream.** Dialogs load when they are needed, and a change to one file no longer redraws a long thread.
- [x] **Every main screen checked in the browser**, on a phone, a tablet and a desktop, light and dark.
- [x] **An empty project offers things to build.**

## Done (PR #56)

- [x] **Problems in files nobody opened.** Check every file in the project from the Problems panel, on main or a branch, and hand one file's problems to the agent.
- [x] **A push says when it is done**, or why it failed, wherever you are in Flint. So do pulls, branch switches and a repository's first push.
- [x] **A shared project opens with a readable README.** It was shown as source.
- [x] **Errors lead to their fix.** A message that names a setting has a button that opens it, also on a failed schedule.
- [x] **Review a pull request** from both command palettes.

## Done (PR #55)

- [x] **Nothing you typed is lost.** Forms ask before they close with unsaved text, and a commit message stays after a reload.
- [x] **A conflict can't be pushed by accident.** Pushing an unsettled file undid the version on GitHub.
- [x] **Calmer settings, project and Git screens**, with 40px controls on touch and clearer words.

## Done (PR #54)

- [x] **JSON as a tree**, next to its source, with folds, a filter and copying a value or its path.
- [x] **Go to symbol** in every file of the project.
- [x] **Search by meaning says when nothing fits.** The nearest code was shown as a result however far off it was.
- [x] **Math** in replies, Markdown previews and shared threads.
- [x] **More than five files.** The rest were refused.
  - Done when: they can go to a project folder in one step, are mentioned in the message, and can be undone.
- [x] **Read a reply aloud**, with the device's own voices.
- [x] **Where a run is.** The time and the step were out of view as soon as you scrolled up.
- [x] **Wide diagrams on a phone** keep a readable size and scroll sideways.

## Done (PR #53)

- [x] **Know where you are in a file.** The function or class you are in stays at the top, a definition or every use opens under the line, and lines can be bookmarked.
- [x] **Look at files that aren't code.** Pictures with zoom, an SVG next to its source, and CSV as a table that sorts.
- [x] **Try a prompt again without losing anything.** Edit one where it stands and send it in a new thread; the old thread stays.
- [x] **See what happened while you were away.** An Activity list of runs that finished, failed or need you.
- [x] **Diagrams and contrast.** Mermaid blocks drawn in your theme's greys, and a high contrast version of every theme.

## Done (PR #52)

- [x] **Review faster.** Changed words marked inside a line, old and new side by side, and files ticked off as viewed.
- [x] **A terminal to work in.** Find, copy all, and open the addresses and files it prints.
- [x] **Any preview size.** Rotate a device, type a size or drag the edges.
- [x] **Keep things in order.** Pinned projects, recently used commands first, a filter over the file tree, and several threads archived, pinned or deleted at once.
- [x] **A layout that stays.** The Overview panel can be dragged wider, and the Agent layout keeps its panels and widths after a reload.
- [x] **Take a thread along** as Markdown, without secrets, and see which threads have a message you didn't send.

## Done (PR #51)

- [x] **Find your way.** Find in a thread, jump to a prompt, tell threads with one title apart, and start from recent files when none is open.
- [x] **Handle several at once.** Drag editor tabs to reorder and split, and select files to move, delete or add to a message together.
- [x] **Recognise projects** by a picture of their page, for the people in them only.
- [x] **Clearer search by meaning and more room for visual editing.** Coloured code by file with weak matches folded, and a panel that resizes and folds.

## Done (PR #50)

- [x] **Quicker switch and lighter threads.** The backup model took almost two minutes to take over, and every bit of a streaming reply sent the latest messages again.
  - Done when: a backup takes over within seconds, the thread says when a model isn't answering, and only the text being written is sent.

## Done (PR #49)

- [x] **Start from Figma.** Paste a link to a frame, and the agent builds it with its real sizes, colours, text and images.

## Done (PR #48)

- [x] **Search by meaning.** Find code by what it does, for people and for the agent, with an index the project's owner turns on.

## Done (PR #47)

- [x] **Visual editing.** Change an element's text and look in the preview, and save it to the source without a model call.

## Done (PR #46)

- [x] **Helpers.** On a big task the agent hands parts to helpers with a context of their own.
  - Done when: several can research at once, ones that edit take turns, and the thread shows what each did and cost.

## Done (PR #45)

- [x] **Slack and Discord messages** when a run finishes, fails, reaches the budget or needs an answer.

## Done (PR #44)

- [x] **Test coverage.** Totals per file, marked lines in the editor, and "Write tests for this file".

## Done (PR #43)

- [x] **Backup model.** A run stopped when its model was down, rate limited or out of credit.
  - Done when: the run goes on with a second model from where it was, and the thread says so.

## Done (PR #42)

- [x] **Share a thread** as a public, read-only page, without secrets, command output or tool results.
- [x] **Fix a failed deploy.** The build log shows why, and one click hands it to the agent.

## Done (PR #41)

- [x] **Stop losing work.** Drafts per thread, follow-ups queued on the server, undo for reverts, and deleted files kept for 30 days.
- [x] **Install Flint as an app.** It has its own window and icon, and says when a run finishes while Flint is closed, if Web Push is set up.
- [x] **Attach text, code and PDF files**, and stage single changes.

## Done (PR #39)

- [x] **Databases for apps.** An app built in Flint had nowhere to keep its data. People connect their own Supabase or Neon project, so Flint pays for no servers.
  - Done when: the agent writes the tables and migrations, the user approves each one before it runs, and a panel shows the rows.
- [x] **CSS and Tailwind help.** Class suggestions, colour swatches, and mistakes in CSS marked.
- [x] **The agent remembers your project.** After a correction it offers to save it as a project rule, and nothing is saved without a yes.

## Done (PR #37)

- [x] **First-run setup.** Without a key, a prompt made a project and then failed.
  - Done when: Flint asks for a key where one is needed, checks it, and goes on with what was typed.
- [x] **Send feedback** from the app, with the page and browser if the sender agrees.
- [x] **Launch basics.** A sitemap, `robots.txt`, and the picture on every shared link.
- [x] **How far new people get.** Times of the first key, project and reply, without cookies or content.

## Done (PR #36)

- [x] **Bring your own key.** A public deployment runs only on each person's own keys, unless its owner chooses to share.
- [x] **Limits per user.** Projects and storage are capped, settings show what's used, and rate limits hold across servers.
- [x] **Delete my account and data.** One confirmed action deletes the projects, threads, files, keys and the account.
- [x] **Privacy policy and terms**, linked from the landing page, sign-in and settings. The text is a draft (see Later).
- [x] **A full content security policy.** Only Flint's own scripts run, and pages talk only to the services Flint uses.

## Done (PR #35)

- [x] **Secrets stay out of share links.** A public link showed a project's `.env` files.
  - Done when: they show neither in the link nor in copies people make from it.
- [x] **Large copies, pulls and rewinds.** Copying a large shared project could stop halfway without saying so, a GitHub pull didn't say when it skipped files, and rewinding a very long thread could fail.
- [x] **Review a pull request.** The agent could follow up on its own pull requests but not read anyone else's.
  - Done when: you pick an open pull request, the agent drafts comments on its lines, and only the ones you choose are posted.
- [x] **Fork a thread** from any message, keeping the original.
- [x] **ESLint in the editor.** Lint errors only showed when someone ran the command.
  - Done when: the project's own ESLint shows its errors in the editor and the Problems panel, and the agent fixes the ones it caused.
- [x] **Markdown preview.** READMEs could only be read as source.

## Done (PR #32)

- [x] **Tests panel.** Tests only ran as a command, with the result as text.
  - Done when: it lists the project's tests, runs all, one file or one test in the browser, and one click hands a failure to the agent.
- [x] **Page check.** Nothing said whether a page is accessible or slow.
  - Done when: a check of the page in the preview lists the problems, points at them, and hands them to the agent.
- [x] **Teammates' cursors.** You saw which file someone had open, but not where they were.
- [x] **Who changed each line**, and names in the file history.
- [x] **Merge editor.** A conflict meant taking one whole version and losing the other.
  - Done when: a file changed on both sides can be merged part by part, on thread branches and after a GitHub pull, with a result you can edit.
- [x] **Screenshots in the README.**

## Done (PR #31)

- [x] **Follow up on pull requests.** Flint opened a pull request and then forgot it.
  - Done when: checks and review comments show on the thread, and one click hands them to the agent, whose fix goes to the same pull request.
- [x] **Comment on a line of the diff.** Feedback on a change had to be described in words.
  - Done when: comments sit on lines, and go to the agent together.
- [x] **The agent uses the app.** It could look at the preview but not click in it.
  - Done when: it can click, type, choose and submit, then sees what happened.
- [x] **Rename symbol, quick fixes and organize imports** for TypeScript and JavaScript, across files.
- [x] **Try two models on one task**, compare the results, the time and the cost, and keep one.
- [x] **Undo for deletes.** Deleted projects and threads stay in "Recently deleted" for 30 days.
- [x] **Scheduled runs**, each on its own branch, that can end in a pull request.
- [x] **Working together.** A project had one person in it.
  - Done when: an owner can invite people to view or edit, everyone sees who is there, two people can type in one file without losing a line, and each person's runs use their own keys.
- [x] **Browser tests in CI.**

## Done (PR #30)

- [x] **The agent checks its own work.** It finished with type errors it had caused.
  - Done when: a run gets the new type errors in what it changed, on main and on branches, and fixes them before its reply shows.
- [x] **The agent sees the preview.** It changed a page without knowing how it looks.
  - Done when: a `viewPreview` tool returns a screenshot, console errors and visible text, and the thread shows the screenshot.
- [x] **Preview for a thread branch.** The preview only ran main.
  - Done when: both layouts can switch between main and a branch, and both keep running.
- [x] **Environment variables** for the preview, commands and deploys, encrypted at rest and redacted from the agent's output.
- [x] **Start a thread from a GitHub issue**, whose pull request closes it.
- [x] **Format document and format on save** (Prettier), and **Vim mode**.
- [x] **Live terminal output per branch.**
- [x] **Clearer budget stops** on the board and in the thread.
- [x] **Voice input** in the composer.
- [x] **README** covers deploys, MCP, slash commands and skills, themes, folder sync and thread branches.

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
