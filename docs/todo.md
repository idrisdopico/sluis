# To do

Open work for Sluis, most wanted first. Done items move to `decisions.md`.

## Hub

- **Hub bugs from the fresh review.** The worktree match is a prefix (ABC-1 finds ABC-12); a half-failed open leaves windows without a tab; close forgets the tab before its windows are closed; a stale tab opens an empty workspace; a half-written `progress.json` breaks the list; a tracker title can add lines to the context file.
- **App: test the panel by hand and polish.** Keyboard flow (open, close with warnings), light mode, a panel that stays out of AeroSpace's way when switching workspaces.
- **App: shortcut that adapts.** If ctrl+cmd+space is taken, the menu says so; a setting to pick another one.
- **Wait for the browser profile switch instead of a fixed delay.** The Dia adapter waits half a second after switching profile; waiting until the active tab changes is sturdier.

## Gate

- **Close the remaining holes from the fresh review.** Rule: block what the gate cannot read for certain. Base branch spelled another way (`heads/main`, `$'main'`); prefix commands (`env -u`, `sudo -u`, `script`); git aliases, `pushd`, `--git-dir`; `gh pr -R owner/repo merge`; the handoff state unquoted. `--force-if-includes` is taken as a force push.
- **D2. Write log.** Every tracker write and every repository action appended to the ticket's audit log.
- **D3. Review the auto-mode allow list.**
- **E1. Monthly trust review.**
