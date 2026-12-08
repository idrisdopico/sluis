# To do

Open work for Sluis, most wanted first. Done items move to `decisions.md`.

## Hub

- **App: test the panel by hand and polish.** Keyboard flow (open, close with warnings), light mode, a panel that stays out of AeroSpace's way when switching workspaces.
- **App: shortcut that adapts.** If ctrl+cmd+space is taken, the menu says so; a setting to pick another one.
- **Hand the tab context to the agent at start-up.** A `SessionStart` hook that reads `SLUIS_CONTEXT`. Changes the protected settings file, so it needs an approval.
- **Wait for the browser profile switch instead of a fixed delay.** The Dia adapter waits half a second after switching profile; waiting until the active tab changes is sturdier.

## Gate

- **D2. Write log.** Every tracker write and every repository action appended to the ticket's audit log.
- **D3. Review the auto-mode allow list.**
- **E1. Monthly trust review.**
