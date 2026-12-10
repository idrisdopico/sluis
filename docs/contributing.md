# Contributing

Rules for adding a feature or fixing a bug in Sluis. Each one comes from a bug that happened here or from a decision in `docs/decisions.md`.

`AGENTS.md` already holds the architecture rules, the gate's rules, the hard lines, the code style and the commands. They are not repeated here. This file is about what `AGENTS.md` does not cover: windows and focus, state files, failure paths, the app, and how to test them. Flow ids such as H2 or A7 point at `docs/test-plan.md`.

Each rule has three parts: the rule, why, and how to check it.

## Windows and focus

**1. Never assume where a new window lands or where focus is. Read it back and correct it.**
Why: a new terminal pulled focus to another workspace, so a new tab opened out of sight; new windows land on whichever workspace has focus (decisions 2026-12-09 and 2026-12-10).
Check: after any step that starts, activates or closes an app, the code asks the window manager where the window and the focus are. The test runs with `newWindowsLand` set and asserts the final workspace of every window and of the focus.

**2. In hub tests, assert the end state, not the calls. If the fake cannot show the real behaviour, change the fake first.**
Why: the fake never moved focus, so no test could see the out-of-sight tab. The table "Where the test fake differs" in the test plan lists what it still cannot show.
Check: the test reads `hub.windows.focusedWorkspace()` and `hub.windows.windows()` at the end. A new fake behaviour comes with a test that fails without it.

**3. One AeroSpace command at a time, synchronous, in one process.**
Why: overlapping focus commands crashed AeroSpace when windows float (decision 2026-12-10).
Check: no `Promise.all`, no async `execFile` around a focus, move or close command. A new entry point that switches tabs goes through `switchToWorkspace`.
The app is the exception: it never waits on AeroSpace with `execFileSync`, because AeroSpace asks the app about its windows while it runs a command, and a main thread that waits cannot answer. Every switch then took 1.5 s (decision 2026-12-10). The app sends its AeroSpace commands one at a time through `oneAtATime` in `app/aerospace-calls.ts`; `test/hub/aerospace-calls.test.ts` fails on a new `execFileSync` in `app/`.

**4. Do not find a window by its title in new code.**
Why: the title is not ours to keep. A live tab's terminal was titled with the bare ticket key on 2026-12-10, which the current match (`key` plus a space) misses. H2 depends on this today.
Check: `grep -n "title.startsWith" src` shows no new line. Prefer the window id seen when the window appeared.

**5. A way to reach an existing tab must never start an agent.**
Why: reopening a waiting tab restarted its session instead of switching to it.
Check: the test for a hotkey, a row, a notification or `open` on an open tab asserts that no terminal was opened and the tracker was not asked.

**6. Close things in the order that leaves you where you expect: windows first, then the move to main, then forget the tab.**
Why: closing a window makes macOS focus another window of that app, which pulled the developer to another tab (decision 2026-12-09).
Check: "moves to main only after the windows are closed" in `test/hub/hub.test.ts` still passes; a new closing path has the same test.

## State files

**7. One function writes each file under `~/.sluis`. A file that another process reads is written to a temp file and renamed.**
Why: a half-written `tabs.json` lost the saved tabs; a half-written `progress.json` crashed the list (decision 2026-12-09).
Check: `grep -rn "writeFileSync" src` shows one writer per file. The reader has a test with a truncated file.

**8. A reader treats a missing, half-written or wrong-shaped file as "no data", never as a crash.**
Why: the same decision. The app polls every 3 seconds and the hooks run on every tool call; one bad file must not stop them.
Check: a test feeds the reader an empty string, `{`, and valid JSON of the wrong shape.

**9. For every new file or field, write down who removes it, and handle every way a tab ends.**
A tab ends by `close`, by its windows being closed by hand (the drop in `liveTab`), by a failed open, and by a draft becoming a ticket.
Why: a session file outlives a tab dropped by hand and is read again when the id is reused; the context file keeps a draft's text after the draft has a ticket.
Check: add the file to the state table in the test plan. One test per ending asserts the file is gone or renamed.

**10. Check an id before it becomes a file name: it matches the key pattern and the file sits in the expected folder.**
Why: the context and ask files are named after input from a hook or another process (decision 2026-12-08: `session-context` reads only the context folder).
Check: a test like "reads nothing outside the context folder or under another name" and "refuses an id that could name a file outside the folder".

**11. The ticket key pattern lives in several files. Use `isTicketKey` where you can; if you change the pattern, change every copy.**
The copies: `src/domains/workspace/open-plan.ts`, `src/domains/workspace/ticket-key.ts`, `src/cli/hub.ts`, `src/domains/gate/command-rules.ts`, `src/adapters/flow/plugin/index.ts`, `app/main.ts`, `app/overlay.ts`, `app/renderer/panel.ts`.
Why: a draft id (`NEW-1`, `SESSION-1`) must pass all of them, or a tab opens that the app cannot close.
Check: `grep -rn "A-Z0-9\]+-" src app`.

**12. New fields on a stored tab are optional, and an older CLI must still read the file.**
Why: the installed app carries its own copy of the CLI and changes only when reinstalled (decision 2026-12-08), while the hooks run the repo's build. Two versions read the same files.
Check: `isStoredTab` still accepts a tab without the field. Run `pnpm app:install` before calling the feature done.

## Processes, waiting and failure

**13. Every call to another program has a timeout and an error that says what to do.**
Why: the AeroSpace, AppleScript, git and tracker calls have none today. The app stops a CLI call after 60 seconds, which leaves a lock, an unfinished progress file and an empty message (H3).
Check: `grep -rn "execFileSync" src` shows `timeout` on new calls. A test with a stub that sleeps gets the plain message.

**14. A flow of several steps either finishes or leaves a state the next run repairs. Decide the order for that.**
Why: an open that failed halfway left windows without a tab, and a retry started a second agent; close forgot the tab before its windows were closed (decision 2026-12-09).
Check: one test per step makes that step throw and asserts what is left: windows, the tab, the lock, the progress file.

**15. Anything that waits has an end: a time limit, a check that the other side is alive, or a way to dismiss it. Test the case where the other side died.**
Why: the Move window closes when the gate's process is gone (decision 2026-12-10). The overlay has no such end yet (A5).
Check: a test in which the writer stops halfway; the waiter stops too.

**16. A wait or a retry loop takes its sleep and its clock as arguments.**
Why: the 2 second wait for a new window cannot be tested without sleeping, so the path where no window appears has no test.
Check: no test sleeps; `closeChecks(hub, ticket, now)` is the model.

**17. A hook command is silent, exits 0 and swallows its errors, so every branch of it needs a test. Nothing else will tell you it broke.**
Why: `AGENTS.md` sets the silence. The price is that a failing `session-event` shows only as a tab whose status never changes.
Check: a test per branch through the function the hook calls, with broken input as one of them.

**18. Never start an agent, close a tab or move a ticket on a signal that can mean two things.**
Why: a fresh session showed "Working" while its agent was idle, because "no report" was read as "busy". Closing after Move treats every waiting state as "done" (A8).
Check: list the states the signal can have (none yet, working, stopped, asked) and test each for each kind of tab: ticket, idea, session.

## The app

**19. Logic goes in the CLI. What must live in `app/` goes in a file that does not import Electron, with tests.**
Why: `AGENTS.md` says the app holds no logic; the files that follow it (`overlay-steps`, `tray-title`, `close-after-move`, `ask-view`, `current-tab`, `panel-workspace`, `overlay-window`) are the tested ones. `main.ts` and the three pages are not.
Check: a new decision in `app/main.ts` or a renderer is one line that calls a tested function.

**20. Every panel action works by keyboard and by mouse, through the same function.**
Why: the panel only handled the keyboard; clicking a row did nothing.
Check: the handlers for ⏎ and for a click call one function. Run manual check A4.

**21. Text on screen comes from the data. A fixed label or a message written for one kind of tab is a bug.**
Why: the "In Progress" badge in the Move window is fixed text; closing a session talks about a worktree and a branch.
Check: for a new message, a test per kind of tab. For a new window, no state name typed into the HTML.

**22. What only the real app runs gets a smoke check. "Tried it by hand" is not done.**
Why: the overlay card stayed empty because Chromium paused a page that never has focus (decision 2026-12-09); closing a tab after Move was only ever tried by hand.
Check: extend `app/smoke.ts` (a new `SLUIS_SMOKE` value if it needs its own scratch folder). It must use a scratch folder, never `~/.sluis`, and must not start the ask watcher.

**23. The main process checks every argument a page sends. A page builds its DOM with `textContent`.**
Why: ticket titles come from the tracker (`AGENTS.md`).
Check: each `ipcMain.handle` validates before it calls the CLI; `grep -rn "innerHTML" app` is empty.

## The gate

Changing the gate needs the developer's approval first (`AGENTS.md`, hard lines).

**24. A new rule adds two rows: the command it blocks and the nearest ordinary command that must stay allowed.**
Why: the gate blocked `$N $M …`, a docs edit that only mentioned a command, and code naming `local.sluis.app`. Each was a missing "allowed" row.
Check: both tables in `test/gate/` have the new row.

**25. What the gate cannot read for certain, it blocks. A new branch never falls through to "allowed".**
Why: decisions 2026-12-08, twice.
Check: the test for the new branch includes an unreadable form (a variable, a glob, a nested shell).

## Tests

**26. A bug fix comes with a test that fails without the fix. Prove it once by running the test against the old code.**
Why: decision 2026-12-09.
Check: stash or revert the fix, run the one test, see it fail, restore.

**27. A test that runs git clears `GIT_*` from its environment and uses a repo in a temp folder. No test touches `~/.sluis`, `~/.config/sluis` or `~/.claude`.**
Why: a test failed only inside the pre-commit hook because `GIT_DIR` leaked into its git calls.
Check: the first lines of `test/hub/git-worktree.test.ts` are the pattern. Hub tests pass a temp `stateDir`.

**28. Run `pnpm check` the way the hooks do before saying it works.**
Why: the hooks run it on the files on disk, with git's environment. `pnpm test` alone skips the typecheck, lint and build, and the gate hook reads the build.
Check: `pnpm check` is green; nothing was committed with `--no-verify`.

## Definition of done: a new feature

- [ ] The decision is in `docs/decisions.md`.
- [ ] The flow is in `docs/test-plan.md` with its tests, and any new state file is in the state table with who removes it.
- [ ] Logic is in a domain or the CLI, behind a port; anything in `app/` is a tested file without Electron.
- [ ] Tests assert the end state for: the normal path, each step failing, a second run at the same time, and each kind of tab the feature touches (ticket, idea, session).
- [ ] Every way the tab can end leaves no file or window behind (rule 9).
- [ ] External calls have a timeout; waits have an end.
- [ ] It works by keyboard and by mouse, on a workspace other than the one the app started on.
- [ ] What only the real app runs has a smoke check, or a manual check with steps in the test plan that you ran and say you ran.
- [ ] `pnpm check` is green, then `pnpm app:install`, then the manual check on the installed app.
- [ ] Nothing private in the diff: `ABC-1` as the example, no real keys, hosts or paths.

## Definition of done: a bug fix

- [ ] You can say in one sentence what was assumed and what really happens.
- [ ] A test fails without the fix and passes with it; you ran it both ways.
- [ ] If the fake could not show the bug, the fake changed first (rule 2).
- [ ] You looked for the same assumption elsewhere (`grep`) and listed what you found, fixed or not.
- [ ] The entry in `docs/decisions.md` says what replaced what; the test plan's "not covered" line is updated.
- [ ] `pnpm check` is green; `pnpm app:install` if the app or the CLI it carries changed.
