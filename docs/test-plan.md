# Test plan

What Sluis must do, which automated test proves it, and what is only checked by hand.
Written from the code as it stands on 2026-12-10, up to "group tabs by kind in the panel" (351 tests, green).

How to read it:

- Each flow lists what must hold, the test that covers it (file, then test name), and what is not covered.
- "Manual" checks open, close or move windows. Run them at a quiet moment, on a ticket you can spare. `ABC-1` stands for a real key from your tracker.
- Flow ids (G1, H3, A7) are used in the gap list at the end and in `docs/contributing.md`.

Update this file when you add a flow or a state file.

## State Sluis keeps

| Where | Written by | Read by | Goes stale when |
| ----- | ---------- | ------- | --------------- |
| `~/.config/sluis/config.json` | you | every CLI command; the app on each panel show | a syntax error fails every command with a bare JSON error |
| `~/.sluis/tabs.json` | `open`, `idea`, `session`, `close`, the adopt step in `session-event`, and `open` when it drops a tab without windows | every hub command | two commands write at once: read, change, write has no lock, the last writer wins |
| `~/.sluis/context/<ID>.md` | each new open | `session-context`; its presence lets `session-event` write | never deleted; rewritten for the ticket when a draft gets one |
| `~/.sluis/context/<ID>.session` | `session-context` | the overlay (waits for a newer mtime) | never deleted; the mtime check makes an old one harmless |
| `~/.sluis/sessions/<KEY>.json` | `session-event` | `tabs`, the app (close after Move) | removed with the tab, by `close` and when a tab without windows is dropped |
| `~/.sluis/progress/<ID>.jsonl` | each new open | the app's overlay watcher | an open that is killed leaves no `done` or `failed` line |
| `~/.sluis/progress/<ID>.lock` | each new open | the next open of that id | left behind by a killed open; taken over after 2 minutes |
| `~/.sluis/asks/app.pid` | the app at start | the gate hook | the app crashes and the pid is reused by another process |
| `~/.sluis/asks/<id>.json`, `<id>.answer` | the gate hook, the app | the app, the gate hook | a killed hook leaves the request; it shows again if its pid is reused |
| `~/.sluis/approvals/<subject>/<gate>.json` | `sluis approve` only | the gate hook | by design: lifetime per gate, single use except `protectedEdit` |
| `~/.sluis/gate.json` | you | the gate hook | unreadable JSON reads as no exceptions |
| the flow's artifact folder (`progress.json`, `plan.md`) | the flow | `tabs`, `open`, `session-context` | the flow lags behind the tracker (decision 2026-12-08) |
| `~/.claude/settings.json` hooks | you (protected) | Claude Code | the hooks name one Node binary and the repo's `dist/` by absolute path |
| `<mainCheckout>/.claude/worktrees/sluis-ideas` | `idea` | every draft tab, they share it | two drafts open at once; the folder exists but is no longer a worktree |
| `~/.sluis/moved.json` | the app, after Move | the app at start | removed with its last ticket; a tab closed by hand is forgotten on the next refresh |
| `~/.sluis/bar.json` | the app, from Show Sluis Dock in the tray menu | the app at start | never removed; a missing or broken file means the dock shows |
| the app's memory: last tab list, overlay runs, the shown ask | the app | the app | the app restarts (also on `pnpm app:install`) |
| `/Applications/Sluis.app/Contents/Resources/main.mjs` | `pnpm app:install` | the panel | `dist/` is rebuilt and the app is not reinstalled |

## Gate

### G1. The hook process

Must hold: a tool call on stdin gives exit 0 (allowed) or exit 2 with a reason on stderr (blocked). An error inside the rules blocks. Only Bash with a command and file tools with a path are checked.

- Covered: nothing. `src/cli/hook.ts` and `createGateContext` in `src/cli/setup.ts` have no test.
- Not covered: the exit codes, `notebook_path`, the protected path list, finding the repo root from `dist/`. Unreadable stdin exits 1, which Claude Code does not treat as a block; so does a `dist/hook.mjs` that Node cannot load.
- Manual (no windows, safe to run now):
    1. `printf '{"tool_name":"Bash","cwd":"/tmp","tool_input":{"command":"git push origin main"}}' | node dist/hook.mjs; echo $?`
    2. Expected: `Sluis gate: Pushing to the base branch 'main' is never allowed. Do not look for another way to do this.` and `2`.
    3. Same with `"command":"ls"`. Expected: no output, `0`.
    4. `echo nonsense | node dist/hook.mjs; echo $?`. Expected: `could not read the tool call` and `1`.

### G2. Commands that are never allowed

Must hold: a push to a base branch, a merge of a pull request, skipping git hooks, `sluis approve`, and defining a git alias are denied, whatever approvals exist.

- Covered: `test/gate/decide.test.ts`, "decide: commands that are never allowed" (`denies: %s`, "denies a push when the branch cannot be resolved", "denies a guarded command after a cd it cannot follow"); "never loosens a rule that is never allowed".
- Not covered: nothing known.

### G3. Approval gates: ready, forcePush, handoff

Must hold: blocked without an approval, and the reason names the exact `sluis approve` command. One approval allows one action. Lifetimes: 60 minutes, `forcePush` 15. An approval for another ticket or gate does not count. A denied part of the command uses up nothing.

- Covered: `test/gate/decide.test.ts`, "decide: commands that need an approval" (all tests there, including "allows once with an approval, then uses it up", "rejects an approval older than an hour", "rejects a force-push approval older than 15 minutes", "keeps approvals when a later part of the command is denied").
- Not covered: `ticketWrite` and `criteriaChange` exist as gates with lifetimes, but no rule produces them yet.

### G4. Protected paths through Edit, Write, MultiEdit, NotebookEdit

Must hold: a change under a protected path needs `protectedEdit`, reusable for 30 minutes. Look-alike paths stay free.

- Covered: `test/gate/decide.test.ts`, "decide: protected files" (`blocks a change to %s`, "allows other files, also ones that only look alike", "allows several edits on one approval for half an hour", "rejects that approval after half an hour").
- Not covered: the real list in `src/cli/setup.ts` (`PROTECTED_IN_REPO`); the tests pass their own list.

### G5. Protected paths through the shell

Must hold: a shell command that can write a protected path needs `protectedEdit`. Reading stays free.

- Covered: `test/gate/shell-writes.test.ts`, "decide: shell commands that change protected files" (`needs the developer: %s`, `leaves reading and ordinary work alone: %s`, "lets a change through on a fresh protectedEdit approval"); `test/gate/shell-grammar.test.ts` (`sees the protected write in: %s`, `sees a relative protected path from the repo root: %s`, "still blocks fixing files in a protected folder").
- Not covered: reading that the gate takes for a write. Seen during this audit: `for f in architecture.js; do cat "$f"; done` is blocked, because `for` is not a known keyword and its word list counts as arguments that may be written. The same holds for readers that are not on the list (`awk`, `sort`, `cut`, `nl`). Reading the hooks path (`git config core.hooksPath`) is denied as skipping hooks, because any word that starts with `core.hookspath` counts. All of these fail closed, so they cost time, not safety.
- Not covered: a write that names no protected path (`git reset --hard`, `git checkout <old> -- .`, `pnpm build` writing `dist/`). The gate reads text; decision 2026-12-08 accepts this.

### G6. Shell grammar and commands the gate cannot read

Must hold: keywords, prefixes, heredocs, substitutions, `eval`, nested shells and inline code never hide a guarded command. What cannot be read for certain is blocked. Ordinary commands pass.

- Covered: `test/gate/shell-grammar.test.ts` (`blocks: %s`, `allows: %s`); `test/gate/shell-writes.test.ts`, "decide: redirects are never a push target" and "decide: heredoc bodies are input, not commands"; `test/gate/decide.test.ts`, "decide: commands the gate cannot read for certain".
- Not covered: `case … esac`, `select`, shell functions, `&&` inside `[[ ]]`. Add a row to the tables when one comes up.

### G7. The developer's exceptions in gate.json

Must hold: a plain push to the base branch passes only in a listed repository; force and delete stay denied there. A gate in `withoutApproval` passes without approval; `protectedEdit` is ignored in that list.

- Covered: `test/gate/decide.test.ts`, "decide: repositories that allow pushing to the base branch" and "decide: gates the developer switched off in gate.json".
- Not covered: reading the file itself (`gateConfig`, `directPushRepos`, `withoutApproval` in `src/cli/setup.ts`): `~` expansion, symlinked repos, a broken file.

### G8. sluis approve

Must hold: it writes an approval only from a terminal (stdin and stdout are TTYs), and only for a known gate.

- Covered: the gate denies an agent running it (`test/gate/decide.test.ts`, `denies: %s`).
- Not covered: the command itself (`approve` in `src/cli/main.ts`) and the approval file store (`src/adapters/approvals/file`): path escaping of the subject, a corrupt file.
- Manual: `echo | sluis approve ready ABC-1`. Expected: "sluis approve only runs in a terminal the developer is typing in." and exit 1. Do not test the success path on a real ticket.

### G9. Asking in the app (gate side)

Must hold: only `handoff` can be answered with a button. Move lets the command through, Not now blocks and says so, a quit app blocks and says so. Without the app the gate asks for `sluis approve`. A fresh approval asks nothing.

- Covered: `test/gate/decide.test.ts`, "decide: asking the developer in the Sluis app" (all five tests); `test/hub/asks.test.ts`, "askInApp" (three tests) and "file asks" (five tests).
- Not covered: the hook killed while it waits (the request file stays); a reused pid in `app.pid` or in a request. See A7.

## Hub

### H1. Open a ticket in a new tab

Must hold: the tracker is asked first; an unknown ticket opens nothing. Then: focus the workspace, write the context, start the terminal with the right flow command, open the ticket page, save the tab. Both windows end on the tab's workspace, and so do you. The agent plans until the plan is approved. A closed or finished ticket asks before reopening.

- Covered: `test/hub/hub.test.ts`, "openTab": "sets up a new tab: workspace first, then the agent and the ticket page", "reports every step of a new tab, ending with the session it waits for", "starts planning, never a build, while the plan is not approved", "asks before reopening a ticket the tracker already closed", "refuses anything that is not a ticket key before touching a window". "opening and closing safely": "puts a new tab's windows on its workspace when they appear on another one", "brings focus back to a new tab when its windows pulled it to another workspace", "keeps a tracker title with line breaks on one line of the context". `test/hub/domains.test.ts`, "planOpen" and "nextFlowStage". `test/plugin-flow.test.ts`, "ticketFetchError".
- Not covered: a window that takes longer than 2 seconds to appear (`openOnWorkspace` gives up without a word; the fake shows windows at once). The terminal or browser not running yet. A browser window that lands elsewhere after the check.
- Manual:
    1. Stand on `main`, with a terminal window of another tab open elsewhere.
    2. Run `sluis open ABC-1` for a ticket without a tab.
    3. Expected: the overlay lists six steps and fades; you are on workspace `ABC-1`; it holds one terminal running the agent and one browser window on the ticket; no window of ABC-1 is on another workspace; `sluis tabs` lists ABC-1.
    4. Repeat with the terminal app quit beforehand. Expected: the same, and no restored terminal windows of other tabs on `ABC-1`.

### H2. Open a tab that already exists

Must hold: it switches and starts nothing: no tracker call, no terminal, no progress file. A terminal that strayed to another workspace is brought back. A tab whose windows are all gone opens afresh.

- Covered: `test/hub/hub.test.ts`: "switches to an open tab without opening anything or asking the tracker again", "reports nothing when it only switches to an open tab", "switches to a tab whose terminal strayed to another workspace, instead of starting it again", "opens a tab afresh when its windows were all closed by hand".
- Not covered: a strayed terminal whose title no longer starts with the ticket key and a space. The match is on the window title (`gatherTerminals`, `src/cli/hub.ts`), and the title changes while the agent runs: on 2026-12-10 one live tab's terminal was titled with the bare key. Such a tab would be dropped and its agent started again. Stray browser windows are not gathered (known). The session file of a dropped tab is not removed.
- Manual:
    1. With ABC-1 open and its agent waiting, go to `main` and run `sluis open ABC-1`.
    2. Expected: "Switched to ABC-1.", no overlay, no new window, the agent's conversation is as you left it.
    3. Move ABC-1's terminal to `main` by hand, then run `sluis open ABC-1` again. Expected: the terminal is back on `ABC-1`, still the same conversation.

### H3. A failed or doubled open

Must hold: a failed open closes the windows it made (only if the workspace was empty before), returns to `main`, saves no tab, releases its lock and reports the open's own error. A second open of the same id while one runs is refused and does not wipe the first one's steps. A lock older than 2 minutes is taken over; a lock is removed only by its owner.

- Covered: `test/hub/hub.test.ts`, "opening and closing safely": "closes the windows of a half-finished open and saves no tab", "leaves windows alone that were on the workspace before a failed open", "keeps the steps of a running open when a second open is refused", "does not remove a lock another open took over", "refuses a second open of a ticket that is still being opened", "takes over a lock left behind by an open that died".
- Not covered: an open that is killed (Ctrl-C, or the app's 60 second limit on the CLI): no clean-up runs, the lock stays for 2 minutes, the progress file never ends. A failure in the browser step after the agent has started. A terminal that landed on another workspace before the failure (it is not closed).
- Manual:
    1. Run `sluis open ABC-1` in a terminal and press Ctrl-C while the overlay shows.
    2. Expected today: the overlay stays on screen until Sluis is quit; `sluis open ABC-1` answers "ABC-1 is already being opened." for up to 2 minutes. This is a gap, see the list.

### H4. The progress file

Must hold: every new open writes `begin`, each step, then `done` or `failed` with the message. A switch writes nothing.

- Covered: `test/hub/hub.test.ts`: "leaves every step in the progress file the app watches, from begin to done", "ends the progress file with the failure when the open fails", "reports nothing when it only switches to an open tab".
- Not covered: `openIdeaWithProgress` and `openSessionWithProgress` (the id is picked before the lock is taken).

### H5. A draft tab from an idea

Must hold: the tab gets the next free `NEW-n`, the agent plans the idea in the shared ideas worktree on the latest default branch, nothing is looked up or shown in the browser, the context says no ticket exists.

- Covered: `test/hub/hub.test.ts`, "opening a tab from an idea": "plans the idea under a draft id, with no ticket to look up or show", "gives every draft its own id, also next to one that already got its ticket", "plans in the clean ideas worktree, never in a checkout whose branch names another ticket", "refuses an empty idea". `test/hub/git-worktree.test.ts`, "freshDetachedWorktree" (two tests).
- Not covered: no network (the fetch fails with a bare git error). The worktree folder existing without being a worktree: `git -C` then acts on the main checkout. Two drafts at once: the second moves the shared worktree forward under the first. An id reused after its tab was closed.
- Manual:
    1. Open the panel, type `try a skip button`, pick "New ticket", press ⏎.
    2. Expected: workspace `NEW-1` with one terminal, the agent started with the plan command and your text, no browser window; the panel row reads "Planning your idea".

### H6. A draft becomes a ticket

Must hold: when the tracker's create command prints a key in a draft tab, the tab takes that key, its windows move to the new workspace, you follow if you were there, the ticket page opens, later hook events still reach the tab. Only a draft is adopted, and never into a key that has a tab.

- Covered: `test/hub/hub.test.ts`: "turns the draft into the created ticket: its windows, its name and its later events", "adopts only a draft, and never a key that already has a tab". `test/plugin-flow.test.ts`, "createdTicket" (two tests).
- Not covered: the hook path that calls it (`sessionEvent` and `createdByTool` in `src/cli/main.ts`: the shape of `tool_input` and `tool_response`). A failure halfway (windows moved, tab not renamed): the hook swallows it and nothing retries. The context file keeps the draft's lines, so after a resume or compact the agent reads "no ticket exists yet" next to the ticket's stage. A tracker command that is not a create but has the word `create` in an argument and prints a key.
- Manual:
    1. In the draft tab from H5, let the flow create the ticket.
    2. Expected: within a few seconds the workspace is named after the new key, terminal and browser are on it, the panel row shows the key and the tracker's title, `sluis tabs` no longer lists `NEW-1`.

### H7. A session without a ticket

Must hold: `SESSION-n`, the agent in the main checkout, typed text as its first message, no flow, no browser. Before its first message it shows as waiting, "Ready for your first message". It never becomes a ticket.

- Covered: `test/hub/hub.test.ts`, "a session without a ticket" (three tests).
- Not covered: a `SESSION-n` id reused while an old `sessions/SESSION-n.json` is still there (left by a tab whose windows were closed by hand): the new session then shows the old state.
- Manual:
    1. Panel, empty search, pick "New session", ⏎.
    2. Expected: workspace `SESSION-1`, the agent idle, the row says "Waiting for you · Ready for your first message", no stage bar.
    3. Close both its windows with the mouse, open a new session. Expected: the same texts again.

### H7a. Another session in a ticket's tab

Must hold: `sluis another <ticket>` (⌘N on a ticket's row in the panel) starts another agent terminal on the tab's workspace, in the tab's folder and with its context, numbered from 2 (`SLUIS_SESSION`). It refuses a ticket without a tab, an idea and a session of your own. Each session keeps its own state (`sessions/ABC-1.2.json`); the tab shows the one that needs you most, so the tray and notifications see a waiting second session. A session whose terminal was closed leaves the list and its number is used again. Closing the tab forgets every session.

- Covered: `test/hub/hub.test.ts`, "another session in a ticket's tab" (seven tests); `test/hub/panel-model.test.ts`, "another session from the panel".
- Manual:
    1. Open `ABC-1`, press ⌃⌘Space, select `ABC-1`, ⌘N.
    2. Expected: a second terminal on `ABC-1` with the agent waiting; the dock shows `ABC-1` as two cards.
    3. Let the second agent stop. Expected: the tab turns amber, the first card stays blue.
    4. Close the second terminal. Expected: one tile again within 3 s.

### H8. Switching: go, window, lining the apps up

Must hold: `go n` goes to the tab at place n of the list, `go 0` to main, and opens nothing. A switch focuses the tab's own terminal and makes each app's window on that workspace the app's current one. `window <id>` focuses that window.

- Covered: `test/hub/hub.test.ts`, "goToTab" (four tests) and "alignApps" (two tests).
- Not covered: two switches at once (two key presses, or a key press during a notification click): each runs its own AeroSpace focus commands, which decision 2026-12-10 says must not overlap. The focused workspace after a switch (the fake's `focusWindow` does not move focus). `sluis window`.
- Manual:
    1. With two tabs open, each with a terminal and a browser window, press ⌥1, then ⌥2, then ⌥0.
    2. After each: click the terminal app's Dock icon, then the browser's. Expected: you stay on the workspace you switched to.
    3. Press ⌥1 and ⌥2 as fast as you can ten times. Expected: AeroSpace keeps running and you end on one of the two.

### H8b. An app click that switches workspace

Must hold: a switch Sluis did not make (macOS raised the clicked app's last window, on another workspace) never leaves you there. The window comes to you, for every app; another tab's agent terminal stays with its tab and you go back, to that app's window on your workspace when there is one. A window that came to you is remembered with where it came from, and closing the tab sends it back there (main when that tab is gone too) instead of closing it. With more than one monitor, a switch that leaves your workspace on screen (you went to the other monitor, or dragged a window there) is yours and left alone.

- Covered: `test/hub/hub.test.ts`, "followFocus" (eight tests). Each rule was broken once on purpose.
- Not covered: AeroSpace calling `workspace-changed` (the fake has no callback).
- Manual:
    1. On a ticket's terminal, click Slack (open on main) in the Dock. Expected: Slack comes to the ticket's workspace; you stay there.
    2. With two tabs, on the first, click the terminal app's Dock icon right after using the second tab's terminal. Expected: you stay on the first tab, on its terminal.
    3. Close the first tab. Expected: Slack goes back to main and stays open.
    4. With an external screen, drag a window from the built-in screen to it. Expected: it stays on the external screen.

### H9. The tab list and its status

Must hold: tickets first, then ideas, then sessions; within each kind waiting first, then failed, working, done. The flow's own failure, question or done wins over the agent's hooks. Each tab carries its windows and whether it is the current one.

- Covered: `test/hub/domains.test.ts`, "freeColor" and "withColors" in `test/hub/tab-color.test.ts`, "gives each new tab a colour no open tab has, and keeps it" in `test/hub/hub.test.ts`. `test/hub/domains.test.ts`, "viewTabs" (six tests, among them "keeps tickets together, then ideas, then sessions, each in the order they were opened" and "keeps a tab in its place when its status or last update changes"). `test/hub/hub.test.ts`: "lists opened tabs with their live status", "lists the windows on each tab's workspace, and none from other workspaces", "marks the tab whose workspace is focused as the current one". `test/hub/progress.test.ts` (all). `test/hub/alfred.test.ts` (all). `test/hub/aerospace.test.ts`, "parseWindows".
- Not covered: the three output modes of `sluis tabs` in `src/cli/main.ts`. AeroSpace not running (the command fails; the app keeps its last list). Note: `AGENTS.md` says `tabs --alfred` reads local files only; it now asks AeroSpace twice.

### H10. session-context (SessionStart hook)

Must hold: silent without `SLUIS_CONTEXT`. Reads only a key-named file in the context folder. Prints the context as data, with the live stage for a ticket tab, and writes the `.session` marker.

- Covered: `test/hub/hub.test.ts`, "sessionContext": "gives a new session the tab context plus where the ticket stands now", "reads nothing outside the context folder or under another name".
- Not covered: `printSessionContext` in `src/cli/main.ts`: the JSON shape Claude Code expects, the marker file, the silent path.
- Manual: `SLUIS_CONTEXT= node dist/main.mjs session-context; echo $?`. Expected: no output, `0`.

### H11. session-event (Stop, Notification, UserPromptSubmit, PostToolUse hooks)

Must hold: silent, always exit 0. `stopped` and `asked` make the tab wait (with the question on one line), `working` clears it, also from a background agent. Events from outside a tab are ignored.

- Covered: `test/hub/hub.test.ts`, "recordSessionEvent" (six tests).
- Not covered: `sessionEvent` in `src/cli/main.ts`: reading stdin, a broken config, the adopt call. Errors are swallowed without a log, so a broken hook shows only as a tab that never changes status.
- Manual: `echo '{}' | SLUIS_CONTEXT=/nowhere/ABC-1.md node dist/main.mjs session-event stopped; echo $?`. Expected: no output, `0`, no new file under `~/.sluis/sessions`.

### H12. Close

Must hold: asks first, naming ticket and title. Warns about uncommitted or unpushed work in the ticket's own worktree (never the shared checkout) and about an agent active in the last 15 minutes. Without a terminal it refuses unless `--force`. Windows close first, then you go to main, then the tab and its session file are forgotten. A failed close keeps the tab.

- Covered: `test/hub/hub.test.ts`, "closing a tab" (five tests); "moves to main only after the windows are closed"; "keeps the tab when closing its windows fails"; "forgets the session when the tab is closed". `test/hub/git-repository.test.ts`, "pendingWork" (three tests).
- Not covered: `close` and `askYesNo` in `src/cli/main.ts` (the question, the `/dev/tty` read, the refusal without a terminal). A window that does not close keeps the tab and says so ("keeps the tab when a window refuses to close, and says so"). Closing from the tab's own terminal. The warning for a busy agent uses the flow's last update only; a session or draft never warns. A session or idea closes without the worktree line ("closes a session without talking about a worktree or a branch").
- Manual:
    1. `sluis close ABC-1 --check`. Expected: a JSON list, empty when nothing is left.
    2. `sluis close ABC-1 < /dev/null`. Expected: the question, then "Not closed. Run it in a terminal to answer, or add --force.", exit 1, tab still listed.
    3. In the tab's own terminal: `sluis close ABC-1`, answer `y`. Expected: all windows of the tab close, you land on `main`, `sluis tabs` no longer lists it, `~/.sluis/sessions/ABC-1.json` is gone.

### H13. Config

Must hold: defaults without a file; `~` expanded in paths; an unknown flow adapter is named in the error.

- Covered: nothing. `src/cli/config.ts` and `createHub` have no test.

### H14. The flow adapter

Must hold: stages map to flow commands; progress and plan approval map to a task state; a worktree is matched on the whole ticket key; tracker errors read plainly.

- Covered: `test/plugin-flow.test.ts` (all), `test/hub/progress.test.ts` (all).
- Not covered: `fetchTicket` and `workDir` (they run a script and git, without a timeout); `recentTickets`.

### H15. The real adapters

Must hold: the AeroSpace, terminal, browser and git adapters do what the port says.

- Covered: `parseWindows` (`test/hub/aerospace.test.ts`), `shellLine` (`test/hub/hub.test.ts`, "shellLine"), git (`test/hub/git-repository.test.ts`, `test/hub/git-worktree.test.ts`).
- Not covered: every AeroSpace command line, both AppleScripts, the `open -na` call. None has a timeout.
- Manual: H1, H2, H8 and H12 are the checks.

### H16. Command line parsing

Must hold: each command in the usage text reaches its function; a bad call prints the usage and exits 2; an error prints `sluis: <message>` and exits 1.

- Covered: nothing. `src/cli/main.ts` has no test.
- Manual: `node dist/main.mjs nonsense; echo $?`. Expected: the usage text, `2`.

## App

### A1. Start, tray, shortcut

Must hold: one instance. No Dock icon. A tray icon with a fixed GUID. ⌃⌘Space toggles the panel; if the shortcut is taken the menu says so. The CLI runs with the login shell's PATH.

- Covered: `test/hub/tray-options.test.ts`, "stays the same across releases, so the menu bar item keeps its place".
- Not covered: everything in `app/main.ts`.
- Manual:
    1. Quit Sluis, start it from `/Applications`. Expected: tray icon in its old place, the panel shows once, no Dock icon.
    2. Start it a second time. Expected: no second tray icon; the panel shows.
    3. Right-click the tray icon. Expected: the menu, with "Open Panel ⌃⌘Space".

### A2. Showing the panel

Must hold: it appears on the screen with the pointer, on the workspace you are on, focused, with the prefix filled in and the current tab selected. It hides on blur and on esc.

- Covered: `test/hub/panel-workspace.test.ts` (two tests), `test/hub/current-tab.test.ts` (five tests).
- Not covered: `showPanel` in `app/main.ts`. The first show after start sends `shown` before the page has loaded, so the prefix and the current row can be missing that one time. Two blocking AeroSpace calls of up to 2 seconds each run in the main process.
- Manual:
    1. On tab ABC-1 press ⌃⌘Space. Expected: the panel in view, ABC-1's row selected and tinted, the prefix in the field with the caret after it.
    2. Go to another tab, press ⌃⌘Space. Expected: the panel in view there too, that tab selected.
    3. Click outside. Expected: the panel hides.

### A3. The panel's rows

Must hold: an empty search (or the prefix alone) shows Main, every tab under a header for its kind (Tickets, Ideas, Sessions), and "New session" in its own list at the bottom, which stays in place while the tabs scroll. A ticket key without a tab offers "Open new tab" first. Other text of 3 characters or more adds "New ticket" below the matches. "New session" is always the last row in the selection order. A paste leaves only the key found in it.

- Covered: `ticketFromPaste` (`test/hub/domains.test.ts`, "ticketFromPaste"); the order of the kinds (H9).
- Covered by `test/hub/panel-model.test.ts`: the rows, the headers, the pinned row, and the selection staying on its tab across a refresh. Not covered: the drawing in `app/renderer/panel.ts`. A search without a match leaves "New ticket" as the first row, so ⏎ starts an agent.
- Manual:
    1. Type part of an open tab's title. Expected: that tab first, "New ticket" and "New session" below it.
    2. Paste a ticket link. Expected: only the key in the field.
    3. Type `main`. Expected: the Main row.

### A4. Panel actions, by key and by mouse

Must hold: ⏎ and a click do the same on every kind of row. → shows a tab's windows, ← hides them, ⏎ on a window focuses it. ⌘⌫ turns the row red with the warnings, ⏎ closes, esc keeps. During an open the panel takes no other action. A failed open brings the panel back with the search kept and the message in red.

- Covered: the smoke test checks the kept search (`app/smoke.ts`, "panel after a failed open").
- Covered by `test/hub/panel-model.test.ts`: every key and click, a click equal to ⏎ for each kind of row, and ⏎ doing nothing while a close check runs. Not covered: the page forwarding events to the model, and what it does with an action. A CLI call that hits the 60 second limit says so (`cliResult`, `test/hub/cli-result.test.ts`).
- Manual:
    1. Click a tab's row. Expected: the panel hides and you are on that tab. Click a group header. Expected: nothing happens.
    2. Click "Main". Expected: you are on `main`. Open the panel again and click "New session" at the bottom. Expected: a new session tab (H7).
    3. Select a tab, press →, select a window, ⏎. Expected: that window has focus.
    4. Select a tab, ⌘⌫. Expected: red row, "Close this tab and all its windows?", any warnings. Esc. Expected: row back to normal, tab still open.
    5. Type `ABC-99999` (no such ticket), ⏎. Expected: no overlay, the panel stays, red text "ABC-99999 was not found in the tracker. Check the key.", the field still holds the key.

### A5. The overlay

Must hold: every new open shows it, whoever started it. Nothing shows until the ticket is found. Steps update live. It never takes focus or clicks. It waits up to 45 seconds for the session marker, then fades. On failure it shows the message and closes.

- Covered: `test/hub/overlay-steps.test.ts` (four tests), `test/hub/overlay-window.test.ts` (three tests), the smoke test (`app/smoke.ts`, "overlay": the real page shows the heading and two steps).
- Not covered: the `done` and `failed` paths, the session wait, `dismiss`. An open that ends without `done` or `failed` closes its overlay after 90 seconds without a new step (`isStalled`, `test/hub/overlay-stall.test.ts`); the timer that calls it in `app/overlay.ts` is not covered. A file event that is missed has no second chance (no polling).
- Manual: H1 step 3 and H3.

### A6. Tray title and notifications

Must hold: the title names where you are and how many tabs need you. One notification per tab that starts needing you, none for the tab you are on, none at start. A click goes to the tab.

- Covered: `test/hub/tray-title.test.ts` (eight tests).
- Not covered: `refresh`, `announce` and `watchFocus` in `app/main.ts`. Refreshes can overlap when the CLI is slow. A click runs `sluis open`, so a click for a tab that was closed meanwhile opens it anew. A stop can be announced a second time, when the agent's later idle notice changes the detail text.
- Manual:
    1. Menu → Send Test Notification. Expected: a banner "Sluis can reach you".
    2. Let an agent stop in a tab you are not on. Expected: one banner "ABC-1 needs you"; the tray count goes up within 3 seconds. Click it. Expected: you are on that tab, no new window.

### A7. The Move window

Must hold: it shows for the oldest pending hand-off, on the workspace you are on. Move or ⏎ allows, Not now or esc refuses. It closes by itself when the agent is interrupted. One at a time.

- Covered: `test/hub/ask-view.test.ts`, "shows the request that has waited longest"; `test/hub/asks.test.ts` (file channel).
- Covered by the smoke run (`app/smoke.ts`): the window shows a posted request and Move writes the answer. Not covered: placing the window on the focused workspace, Not now, esc. The window takes focus when it appears and ⏎ means Move; no answer counts in the first 800 ms (`isArmed`, `test/hub/ask-view.test.ts`), which stops a key already on its way but not one typed a second later without looking. After you switch workspace the window is no longer in view, and nothing else (tray, panel, notification) says a move is waiting. A request left by a killed hook shows again if its pid is reused.
- Manual:
    1. Let the flow reach its hand-off in tab ABC-1. Expected: a window "Move ABC-1 to <state>?" on your current workspace, focused on the Move button.
    2. Press esc. Expected: "ABC-1 stays where it is", the window closes, the agent reports it was not moved, the ticket did not change.
    3. Repeat, and interrupt the agent (esc in its terminal) instead of answering. Expected: the window closes within a second.
    4. Repeat, switch to another tab without answering. Note where the window is; expected by design is that you can still reach it.

### A8. Closing the tab after Move

Must hold: after Move the tab closes once its agent has worked on and then stopped, and only if the close check finds nothing. Otherwise a notification says why it stays.

- Covered: `test/hub/close-after-move.test.ts` (four tests) for the decision.
- Not covered: `closeMovedTab` and its wiring in `app/main.ts` (only ever tried by hand). "Stopped" is any waiting state, so a permission prompt or a question during the rest of the finish also closes the tab. The list of moved tickets lives in memory and is lost when the app restarts.
- Manual:
    1. Answer Move for a ticket whose worktree is clean and pushed. Expected: the agent finishes; then one notification "ABC-1 moved and closed", the tab's windows close, you are on `main`.
    2. Same with an uncommitted file in the worktree. Expected: "ABC-1 moved, tab left open" with the reason; the tab stays.

### A9. The IPC bridge

Must hold: the page reaches only the calls in `app/bridge.ts`. The main process checks every argument (ticket key, window id, ask id and answer). Pages build the DOM with `textContent`.

- Covered: `test/hub/overlay-window.test.ts`, "keeps the page isolated from Node".
- Not covered: the argument checks in `app/main.ts` and `app/ask-window.ts`; the panel and ask window options.

### A10. Smoke mode

Must hold: `pnpm smoke:app` starts the real app against a scratch folder, checks the overlay page and the panel, prints `ok` or `FAILED`, and exits 0 or 1. It leaves `~/.sluis` alone.

- Covered: it is itself the test. It is not part of `pnpm check`.
- Not covered: it takes the screen for about 7 seconds, and its waits are fixed (150 ms, 1 s, 5 s), so a slow machine can fail it.

### A11. Install

Must hold: build, smoke test, package, quit the old app, replace it, sign it as `local.sluis.app`, start it. A failed smoke test or signature installs nothing new.

- Covered: nothing automated beyond the smoke test it runs.
- Not covered: the old app still running after 5 seconds (it is removed anyway). Quitting the app refuses a pending Move and forgets tabs waiting to close after Move.
- Manual:
    1. With no Move window open, run `pnpm app:install`. Expected: "Installed and started /Applications/Sluis.app", the tray icon in its old place.
    2. `cmp /Applications/Sluis.app/Contents/Resources/main.mjs dist/main.mjs`. Expected: no output.
    3. Send Test Notification. Expected: a banner (proves the signature).

### A12. Git hooks

Must hold: every commit and push runs `pnpm check` on the files on disk.

- Covered: by use. `test/hub/git-worktree.test.ts` clears `GIT_*` so it passes inside the hook.
- Not covered: `test/hub/git-repository.test.ts` does not clear `GIT_*`, and the git adapters pass the environment on as it is. It passes inside the hook today; the same leak can reach it.
- Manual, in your own terminal (the gate denies an agent this command, see G5): `git config core.hooksPath`. Expected: `.githooks`.

### A13. The dock

The bar was a top bar until 2026-12-11 and is now a dock down the left edge (the code keeps the name `bar`). Statuses dated 2026-12-10 were run on the top bar; they stay where the code they cover did not change: following the workspace, the own-window filter, the panel hide, the clock and the lifetime.

Must hold:
- **Placement:** one glass dock at the left edge of the main screen, centred between the top and bottom of the room macOS gives windows. Its window is wider than the dock, for callouts and fanned-out sessions; everywhere outside the dock, clicks go through to the windows below.
- **Focus:** it never takes focus, and it shows on the workspace that screen shows.
- **Tabs:** one tile per ticket, in the panel's order, with a line between tickets, ideas and sessions. A ticket shows its number, an idea a bulb, a session a prompt. A dot at the corner gives the state; a waiting or failed tile is tinted. The current tile is lighter, with a dot to its left. A waiting or failed tab you are not on has a callout beside it with its detail; any tile shows one on hover. Tiles that do not fit go into "+N" with the most urgent state among them. The current tile never goes there.
- **Stacks:** tabs for the same ticket are one tile of cards on top of each other, with the most urgent state. On hover the cards fan out to the right; each card shows its own state and, on hover, its title and detail.
- **Clicks:** a tile, a card or a callout switches through `open`, as the panel does. The Sluis icon, + and "+N" open the panel.
- **System items:** time and battery at the bottom. A Mac without a battery shows none.
- **Not a tab window:** the dock is the app's own window. The hub never counts it, lists it or closes it as one of a tab's windows.

Covered by tests:
- `test/hub/bar-model.test.ts`: the order, labels, the current tile, callouts, groups, stacks, exact heights, overflow, the clock text.
- `test/hub/bar-window.test.ts`: placement from the screen's room, and window options.
- `test/hub/visible-workspaces.test.ts`: the workspace on the bar's screen, not the focused one.
- `test/hub/battery.test.ts`, `test/hub/bar-setting.test.ts`, `test/hub/live-window.test.ts`.
- `test/hub/aerospace.test.ts`: the app's own windows are no tab's windows.
- `test/hub/aerospace-calls.test.ts`: one AeroSpace command at a time, and no waiting call in `app/`.
- The smoke run: the page draws the tabs it is sent, and its clock runs.

The checks below are for the installed app. Status is one of: **pass** (with the date it was run), **suspected** (read in the code, not run), **known limit**, or **not run**. Run them with two tabs open, `ABC-1` and `ABC-2`, starting on main.

#### Start and placement

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B1 | Start the app | The dock shows within 2 s with every open tab, the time and the battery | pass 2026-12-11 (no tabs open) |
| B2 | Look at the left edge | The dock is centred, 12 px from the edge, nothing cut off | pass 2026-12-11 (no tabs open) |
| B3 | Plug in an external screen, then unplug it | The dock moves to the main screen and back | not run |
| B4 | Untick Show Sluis Dock, quit, start | No dock until it is ticked again | not run |
| B5 | Start the app while AeroSpace is not running | The bar shows, no tab is marked, no error dialog | not run |

#### Following the workspace

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B6 | Click `ABC-1` in the dock | You are on `ABC-1`; the dock is there at once, with that tile marked | pass 2026-12-10 (top bar) |
| B7 | Press ⌥0, then ⌥1 | The bar is on the new workspace without a visible gap | known limit: gone for up to 0.5 s |
| B8 | Switch ten times in a row, as fast as the keys go | Each switch takes under 0.2 s; the bar ends in place; no error dialog | pass 2026-12-10 (0.03 to 0.06 s each) |
| B9 | Time a switch with the bar managed by AeroSpace, then with Sluis quit | Within 0.05 s of each other | pass 2026-12-10 (0.08 s against 0.09 s) |
| B10 | Put an app in native full screen | Decide what must hold; today unknown | not run |
| B11 | Run `aerospace reload-config`, then switch | The bar still follows | pass 2026-12-10 |

#### The bar among a tab's windows

AeroSpace lists the bar as a window on the workspace you are on. The hub reads that list for a tab's windows, for the count that decides whether a tab still exists, and for closing a tab. Nothing in `src/cli/hub.ts` or the AeroSpace adapter leaves the app's own windows out.

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B12 | On `ABC-1`, close the tab from the panel (⌘⌫) | The tab's windows close; the bar stays | pass 2026-12-10, was a bug: the bar closed with the tab |
| B13 | On `ABC-1`, open the panel and press → | The tab's windows list no "Sluis" | pass 2026-12-10 on the app chips, was a bug; the chips are gone since 2026-12-22, run again on the list |
| B14 | Close every window of `ABC-1` by hand while on it, then open it again | A fresh tab opens: the old one was dropped | tests only (`test/hub/aerospace.test.ts`) |
| B15 | Close a tab and read the message | The window count leaves the bar out | pass 2026-12-10, was a bug: it counted the bar |
| B16 | Open a new tab from the panel | The terminal and the page land on the new workspace; the bar follows | pass 2026-12-10 |

#### What the bar shows

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B17 | Let an agent stop | Its tab turns amber and shows the detail within 3 s | pass 2026-12-10 |
| B18 | Answer the agent | The tab turns blue within 3 s; the note is gone | not run |
| B19 | Have a ticket, an idea and a session open | A line before the first idea and before the first session | tests only |
| B20 | Open more tabs than fit | "+N" with the most urgent state; the current tab still shows; nothing is cut off | tests only |
| B21 | Hover a tile with a long title | The callout ends in an ellipsis at 300 px | not run |
| B22 | Be on main | No tab is marked | pass 2026-12-10 |

#### Clicks

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B23 | Click a tab you are not on | A switch; no new terminal; the window you worked in keeps no stray focus ring | pass 2026-12-10 (switch only) |
| B24 | Click the tab you are on | Nothing happens | pass 2026-12-10 |
| B25 | Click a waiting tab's callout | A switch to that tab | not run |
| B26 | Click the Sluis icon, +, and "+N" | The panel opens each time | pass 2026-12-10 (icon only) |
| B27 | Click a tab while the panel is open | The panel closes and you switch | pass 2026-12-10, was a bug: the panel stayed and pulled you back; no automated test |
| B28 | Click a tab while another tab is opening (overlay on screen) | Decide what must hold; today unknown | not run |

#### Clock and battery

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B29 | Watch a minute pass | The time changes within 10 s of the minute | pass 2026-12-10 (matched the system time) |
| B30 | Unplug the charger | The bolt goes within 60 s | not run |
| B31 | Close the lid for a minute, open it | The time is right at once; the bar is in place | not run |

#### With the rest of macOS

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B32 | Click in the empty strip right of the dock, then on a window under a callout's place while no callout shows | Both clicks reach the window below | not run |
| B32a (old, top bar) | Move the pointer to the top edge | Rest the pointer on the edge for half a second: the bar steps aside and the system menu bar can be used. Move 60 px down: the bar is back. A quick touch of the edge keeps the bar | pass 2026-12-10, was a bug: the bar covered the menu bar |
| B33 | Get a notification banner | The banner is readable and not under the bar | not run |
| B34 | Open Mission Control | The bar does not show as a window to pick | not run |

#### Lifetime

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B35 | Quit the app | It is gone within 2 s, without an error dialog | pass 2026-12-10 |
| B36 | Run `pnpm app:install` while the app runs | A new process; the old one is gone | pass 2026-12-10 |
| B37 | Leave the app running for a working day | No error dialog; AeroSpace's idle CPU is what it is with Sluis quit | not run; 10 to 16 % seen with Sluis, no baseline yet |
| B38 | Close the bar's window with `aerospace close --window-id <id>` | A new bar shows within 3 s | pass 2026-12-10 |
| B39 | Let the Mac sleep, then wake it | Every window is still on the workspace it was on | failed once 2026-12-10: every window of main was on a tab's workspace after a wake; cause not found, not shown to be Sluis |

#### Stacks

| Id | Do | Expected | Status |
| -- | -- | -------- | ------ |
| B40 | Have two sessions in one tab (H7a), hover the stack | The cards fan out to the right; the hover holds while the pointer crosses the gaps | not run |
| B41 | Click the second card | Its terminal gets the focus, on whichever workspace | smoke only |
| B42 | Hover the Sluis icon, home, +, the clock, and a tile | Each shows its label: Sluis and ⌃⌘Space, Main, New, the date and battery, the tab's title and detail; every label starts at the same distance from the dock | smoke only; was a bug 2026-12-11: the clock's label started 4 px further left |
| B43 | On a tab, click home (the house under the Sluis icon), with and without the panel open | You switch to main, the panel closes, and home gets the current look and marker | pass 2026-12-11 (look on main seen live); the click is smoke only |
| B44 | Let a tab ask for you ("Claude stopped"), wait, then let it ask something else | Its note shows beside the tile for 8 s and goes; a new note shows again for 8 s; hovering the tile shows it any time; switching to the tab and away does not bring it back | not run; the timing is unit tested; was a bug 2026-12-11: a switch brought the note back |
| B45 | Run `app/install.sh` (it runs the smoke test) while you work in another app | Nothing shows, you keep the keyboard, and no window moves | pass 2026-12-11 by sampling the frontmost app during a run (45 of 45 samples stayed in yours); was a bug: the app came forward from the overlay check on; no automated test |

#### Automated checks for the bar

- **`pnpm check`:** the unit tests listed above.
- **The smoke run** (`pnpm smoke:app`, part of every install), on the real page:
    - the tabs it is sent and a running clock;
    - 30 tabs: all accounted for, "+N" shown, the dock within the window (B20);
    - what a waiting tab asks is in a callout (B17);
    - a tab with two sessions is one tile with two cards, and a click on the second asks for its window (B41);
    - the pointer over the icon, home, +, the clock and a tile shows each label, and moving away hides them (B42);
    - a click on home asks for main and closes an open panel (B43);
    - a click on a tab asks for that ticket and hides an open panel first (B23, B27);
    - a bar whose window was closed comes back with its tabs (B38).
- **`pnpm bar:check`**, against the running app and the real AeroSpace. It switches workspaces for about 20 seconds, so run it by hand after a change to the bar:
    - ten switches in a row, each under 0.2 s (B8, B9);
    - the bar is on the workspace you are on after them, and after each single switch (B6, B7);
    - the bar comes back after `aerospace close` on its window (B38);
    - the app still runs.

Each smoke check was broken once on purpose: without the panel hide, without the bar's return, and with a width estimate that is too small (top bar). For the dock, grouping by workspace instead of ticket fails the stack test. The smoke run once hung after its checks: `app.exit()` sends no `before-quit`, so the dock's close handler opened it again during the exit; the smoke run now quits the way Quit does.

Still by hand: clicks through the empty part of the window (B32), the fan-out on hover (B40), closing a real tab (B12, B15, they start an agent), and everything marked "not run".

### A14. The checks that prove a ticket is done

Must hold:
- **Which checks:** CI green, `/review-pr` on the PR's head commit, `/e2e` passed, `/alpha` released (only when the PR adds a changeset), a video on the PR or the ticket, and the ticket in the hand-off state or done.
- **Evidence only:** a check passes on GitHub's results for the PR's head commit, the tracker, or a review report a hook saw. A push after `/e2e` or `/review-pr` asks for it again.
- **Status:** a ticket the flow calls done waits for you while a check is left, fails on a failed one, and works while one runs. Only with every check passed is it done.
- **Reading:** `sluis checks` asks GitHub and the tracker once a minute, from the app; a source that does not answer keeps what it said last. The tabs refresh reads the saved result and asks nothing.
- **Asking:** a `/e2e` or `/alpha` chip on an open PR is a button; a click comments the command on the PR and does not open the tab.
- **Drawing:** one line under the status: an icon per check (its shape says which, its colour how it stands, its label and tooltip say both in words), then the PR and agent buttons on the right. The windows of a tab are listed with →, not as chips.

Covered by tests:

- **`pnpm check`:** each rule (`test/hub/done-checks.test.ts`), reading `gh pr list` output: the ticket's PR, a check's latest run, cancelled runs, the changeset and videos (`test/hub/github-pull-requests.test.ts`), the hub reading, keeping and commenting (`test/hub/hub.test.ts`), and the Stop hook recording a report with the commit it reviewed (`test/cli/cli.test.ts`). Each was broken once on purpose.
- **The smoke run:** a row draws its chips, and a click on `/e2e` asks for it and opens nothing; without the click's own branch the row opened.
- **Once by hand, read-only, 2026-12-17:** three real PRs through the GitHub reader: a merged one, one with failing CI, one with checks running and `/e2e` passed.

### A15. From a ticket to its PR and its agent

Must hold:
- **PR:** once Sluis has read a ticket's PR, its row has a `PR #n` button (and ⌘P on the selected row). It shows the PR in the browser on the ticket's workspace and switches there; the window Sluis opened for it last time is focused instead of opening another, while it is still on the workspace.
- **Agent:** every ticket row has an `Agent` button (one per session, `Agent 2` and so on, when there are more), and ⌘T goes to the first. It focuses that agent's terminal; when its window is not known, it opens the tab, which brings the terminal forward.
- **Neither click opens the row.**

Covered by tests:

- **`pnpm check`:** the hub opening the PR window, reusing it, opening it again once it is closed, and refusing without a PR (`test/hub/hub.test.ts`), and ⌘P and ⌘T on each kind of row (`test/hub/panel-model.test.ts`). Each was broken once on purpose.
- **Once by hand, 2026-12-21:** on a real ticket: the PR opened on its workspace and a second ask focused the same window; the `Agent` jump from main focused the terminal, and a tab without a known terminal opened onto it.
- **The smoke run:** a row draws `PR #7` and `Agent`, and their clicks ask for the PR and the terminal's window and open nothing; without the click's own branch the row opened too.

Still by hand: a real `/e2e` click, and the review recorded at the end of a real `/review-pr` turn. A bare attachment link counts as a video; a screenshot uploaded with `gh --attach` looks the same and would count too.

### A16. The panel is a board: which apps run in which tab

Must hold:
- **Opening:** ⌃⌘Space opens the panel with the keys in it, so the arrows work at once, whichever app had them.
- **Typing filters:** text past the ticket prefix keeps the columns it names (ticket, tab title, workspace, or a window's app or title), and adds one last column with what it can start: Open new tab for a ticket key without a tab; for other text New session (its tile, so ⏎ starts one) and, from three letters, New ticket for the idea under it. The selection starts on the tab a typed key names, else on the first column, so a match wins ⏎. Esc clears the text and brings the whole board back; a second Esc hides the panel.
- **Arrows keep the row:** ← and → aim for the row you were on, so passing a shorter column (or a refresh on a tile) and coming back lands on the same window again. ↑ ↓, the pointer and a click pick a new row to aim for.
- **Fixed sizes:** columns keep one width and every window name two lines, so a window opening or a tab closing does not resize the rest. When the columns do not fit, the cut-off side fades and says how many are there ("3 more ›"); a click on it scrolls that way.
- **Up to date:** the board follows windows closed in their own app, also after a drag that ended outside the panel.
- **Columns:** one per workspace: main first, then workspaces with windows and no tab in number order, then the tabs in their own order. Each column shows its windows with the app's own icon. An agent terminal is named `Agent` (`Agent 2` and so on); any other window after its title, or its app when it has none. Sluis's own windows are left out. The panel starts on the tile of the tab you are on.
- **Going:** a click or ⏎ on a window goes to that window; on a tile, to that tab (main for home). ⌘P opens the tab's PR, ⌘T its agent, ⌘N another agent. The card beside the board shows the selected tab's status, its checks (with `/e2e` and `/alpha` as buttons), its stage, and its PR and Agent buttons.
- **Moving:** dragging a window onto another column, or "Move to…", moves it to that workspace and keeps it selected.
- **Adding:** the + under a column offers "Another agent" (ticket tabs only) and "Browser window". The second opens an empty browser window on that workspace (`sluis browser <workspace>`) and takes you there.
- **Closing:** ⌘⌫ on a tile closes the tab after its close check and warnings. On a window it asks first ("⏎ Close <app> · esc Keep it open"), and only a second ⏎ closes the window.

Covered by tests:

- **`pnpm check`:** reading the windows with their app paths, the column order, the window names, the arrows moving from tile to windows and staying inside the board, a refresh keeping a moved window or a tile selected (`test/hub/board-model.test.ts`). Counting the columns out of view. In `test/hub/panel-model.test.ts`: starting on your tile, ⏎ and clicks on tiles, windows and main, closing a tab and a window, ⌘P, ⌘T and ⌘N, every other key reaching the field, and typing: which columns stay, what the text can start, where the selection starts (the named key first), a refresh keeping it, and Esc. Also `openBrowser` (`test/hub/hub.test.ts`).
- **The smoke run:** the panel draws the columns it is sent, with `Agent` and the window title as names and the board's shortcuts, and a click on a window asks for that window. Typing filters the board and offers a new tab, ticket and session; the card shows a ticket's checks and its PR and Agent buttons. The board still redraws after a drag that never ended, and the panel takes the keys from another app when shown.

Still by hand: dragging between columns, the native menus of + and "Move to…", the "more" hint while scrolling, and the icons Quick Look draws for each app.

### A17. Back and forward between workspaces, as in a browser

Must hold:
- **History:** every workspace you land on, however you got there, joins the history (up to fifty). ⌃⌘[ goes back to the one before, ⌃⌘] forward again, from any app; the tray menu and the ‹ › at the top of the dock do the same. Going somewhere new after going back drops what was ahead.
- **Gone workspaces:** a closed tab's workspace is skipped. With nowhere to go, nothing happens and the dock's arrow is dimmed.

Covered by tests:

- **`pnpm check`:** back and forward, arriving no new visit, dropping what was ahead, skipping gone workspaces and the one you are on, the limit (`test/hub/history.test.ts`).
- **The smoke run:** the dock's arrows follow what it is sent, and a click on the lit one asks to go back.

Still by hand: the shortcuts themselves, and that switching back lands on the workspace (AeroSpace).

## Where the test fake differs from the real systems

The fake hub in `test/hub/hub.test.ts` (`fakeHub`) is the only stand-in for AeroSpace, the terminal and the browser. It keeps one desktop per test (windows and focus) that every `fakeHub` shares, as runs of the CLI share the real one: the window count follows the windows, and focusing a window moves you to its workspace.

| The fake | The real thing |
| -------- | -------------- |
| `closeWorkspace` closes every window and changes no focus | a window can refuse to close; macOS then focuses another window of that app |
| a new window is in `windows()` at once | it appears later; `openOnWorkspace` polls for 2 seconds |
| a new window lands on the focused workspace; `newWindowsLand` moves focus first | the same, but which window an app shows first is up to the app |
| a terminal keeps the title it was given | the title changes while the agent runs |
| the flow answers at once | the tracker script and `git fetch` use the network |
| no Electron at all | main process, three pages, IPC |

## Gaps to close first

Most of the first list was closed on 2026-12-10: the stateful fake desktop, the terminal found by its window, an end for every overlay, close after Move on a stop only, the panel model, the CLI end to end, timeouts on external calls, state files at the end of a tab, the Move window in the smoke run, close reporting what is left, reading loops in the gate, and one switch at a time. `docs/decisions.md` has a row for each.

What is left, most valuable first:

1. **The hook on input it cannot read (G1).** It exits 1 and says nothing was checked; Claude Code blocks only on exit 2, so the action goes through. Needs the developer's approval, as every gate change does. Test: `test/cli/cli.test.ts` already feeds it broken input; assert exit 2.
2. **Arguments with a variable the gate cannot resolve (G5).** `protectedFile` skips them, so `rm "$X"` with an unknown `X` passes the protected-path check. Needs approval. Test: a row in the "needs the developer" table.
3. **The external time limits (H15).** No test: one would have to sleep. A stub command on the `PATH` that sleeps, with the limit passed in, would do it.
4. **The overlay's stall timer and the page side of the panel (A3, A5).** The rules are tested (`isStalled`, the panel model); the timer in `app/overlay.ts` and the drawing in `app/renderer/panel.ts` are not. A smoke check per page is the way.
5. **Two commands writing `tabs.json` at once (H1).** Read, change, write has no lock; the last writer wins. Test with the store and two interleaved saves.
6. **A request left by a killed hook (A7).** It shows again if its pid is reused. Store the start time of the process next to the pid.
