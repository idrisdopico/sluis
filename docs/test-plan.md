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

### H8. Switching: go, window, lining the apps up

Must hold: `go n` goes to the tab at place n of the list, `go 0` to main, and opens nothing. A switch focuses the tab's own terminal and makes each app's window on that workspace the app's current one. `window <id>` focuses that window.

- Covered: `test/hub/hub.test.ts`, "goToTab" (four tests) and "alignApps" (two tests).
- Not covered: two switches at once (two key presses, or a key press during a notification click): each runs its own AeroSpace focus commands, which decision 2026-12-10 says must not overlap. The focused workspace after a switch (the fake's `focusWindow` does not move focus). `sluis window`.
- Manual:
    1. With two tabs open, each with a terminal and a browser window, press ⌥1, then ⌥2, then ⌥0.
    2. After each: click the terminal app's Dock icon, then the browser's. Expected: you stay on the workspace you switched to.
    3. Press ⌥1 and ⌥2 as fast as you can ten times. Expected: AeroSpace keeps running and you end on one of the two.

### H9. The tab list and its status

Must hold: tickets first, then ideas, then sessions; within each kind waiting first, then failed, working, done. The flow's own failure, question or done wins over the agent's hooks. Each tab carries its windows and whether it is the current one.

- Covered: `test/hub/domains.test.ts`, "viewTabs" (five tests, among them "keeps tickets together, then ideas, then sessions, each in status order"). `test/hub/hub.test.ts`: "lists opened tabs with their live status", "lists the windows on each tab's workspace, and none from other workspaces", "marks the tab whose workspace is focused as the current one". `test/hub/progress.test.ts` (all). `test/hub/alfred.test.ts` (all). `test/hub/aerospace.test.ts`, "parseWindows".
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

Most valuable first. Each says how to test it.

1. **One stateful fake of AeroSpace (H1, H2, H8, H12).** Replace the ad hoc fake with a small model in `test/hub/`: windows have a workspace, focus is one window, `focusWindow` moves the focused workspace, `windowCount` is derived, `closeWorkspace` can leave a window and moves focus to another window of the same app, a new window lands on the focused workspace, and starting an app can first focus its last window. Then assert the end state (where you are, where each window is) instead of the calls made. This would have caught three of the recent bugs.
2. **Find a tab's terminal without its title (H2).** Have `openOnWorkspace` return the ids of the windows it saw appear and store them on the tab. Test: a strayed terminal with any title is brought back and no agent starts. Until then, add the failing case: a stray titled with the bare key.
3. **An end for every overlay (A5, H3).** Move the run handling in `app/overlay.ts` into a pure reducer (events in, "show, update, close" out) next to `overlay-steps.ts`, with a rule that a run without a new line for N seconds closes. Test the reducer with `begin` and steps and no end. Add a smoke check: play a run without `done`, expect no overlay window after the limit.
4. **Close after Move, in one piece (A8).** Extend `tabsToClose` to tell a stop from a question (the session file would need to keep which event it was) and test: a permission prompt after Move does not close the tab. Then extract `closeMovedTab` to take `runCli` and `notify` as arguments and test its three outcomes with fakes.
5. **The panel as a pure function (A3, A4).** Move `rows()` and the key and click handling into `app/panel-model.ts`: state plus event in, state plus action out, no DOM. Test: click equals ⏎ for each row kind, in both lists; a header is never a row; the selection follows the ticket, not the index, across a reorder; ⏎ during a pending close check does nothing. The page then only renders and forwards.
6. **The CLI end to end with a scratch home (G1, G8, H10, H11, H13, H16).** Spawn `tsx src/cli/main.ts` and `tsx src/cli/hook.ts` with `HOME` set to a temp folder and a stub `aerospace` script first on `PATH` (it prints canned JSON and logs its arguments). Test: exit codes of the hook, `session-event` is silent and exits 0 on broken input, `session-context` prints the hook JSON and writes the marker, `approve` refuses without a TTY, `close` refuses without a terminal, a bad config names the file.
7. **Timeouts on every external call (H1, H5, H14, H15).** Give `execFileSync` in the adapters a timeout and a plain message. Test with a stub command that sleeps: the open fails with that message, closes its windows and writes `failed`. Make the settle wait in `openOnWorkspace` injectable and test the path where no window appears.
8. **State files at the end of a tab (H2, H6, H7).** Test: after a tab is dropped because its windows are gone, no session file is left for it; a reused `SESSION-1` starts as "Ready for your first message"; after adoption the context file names the ticket.
9. **The Move window (A7).** Add `SLUIS_SMOKE=ask`: post a fake request into a scratch asks folder, expect the window, answer through the page, expect the answer file. Take the "from" state from the tracker instead of fixed text. Add a short delay before ⏎ counts, and test it in the page model.
10. **Close reports what it closed (H12).** After closing, count the windows that are left; keep the tab and say so when any remain. Test with the stateful fake's refusing window. Fix the message for a session in the same change, with a test per tab kind.
11. **Gate: reading that is blocked (G5).** With approval for the gate change: add `for f in dist/hook.mjs; do cat "$f"; done`, an `awk` read and `git config --get core.hooksPath` to the "leaves reading and ordinary work alone" table.
12. **One switch at a time (H8).** A lock file around `switchToWorkspace`; a second switch waits or gives way. Test with two calls and a fake that fails when focus commands interleave.
