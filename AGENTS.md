# AGENTS.md

Sluis is a zero-trust layer and task hub for agentic work. A task moves through stages (plan, build, review, ready); between stages sits a gate that needs the developer's approval. Decisions are in `docs/decisions.md`, open work in `docs/todo.md`. The full plan is in `docs/private/plan.md`, which is not published.

This repo is public. Never add anything about an employer, a colleague, an internal system, a ticket or a credential: no company or project names, no real ticket keys, no internal paths or hosts. Use `ABC-1` as the example ticket. Such notes go in `docs/private/`, which git ignores.

An agent maintains this repo and remembers nothing between sessions. Read `docs/decisions.md` before changing anything, and add an entry when the developer decides something.

## Commands

```bash
pnpm check      # typecheck, lint and tests; run before reporting anything done
pnpm lint
pnpm test
pnpm sluis flow-command build ABC-1
pnpm sluis open ABC-1          # open or switch to the ticket's tab
pnpm sluis tabs --alfred abc   # the panel's list, as an Alfred Script Filter
pnpm sluis go 2                # switch to the second tab in the list (bound to option+2)
pnpm sluis close ABC-1         # close the tab and its windows; asks first when work is left
pnpm app                       # run the menu bar app from source
pnpm app:install               # build Sluis.app and put it in /Applications
```

## The hub

One AeroSpace workspace per ticket, named after its key. Everything else lives on the permanent `main` workspace (option+0); closing a tab returns there. `sluis open <KEY>` reads where the ticket stands from the flow port, then either switches to its workspace or creates it: focus the workspace, open a terminal in the ticket's worktree (or the main checkout) running the agent with the flow's next command, and open the ticket in a new browser window. An agent builds only when the flow says the plan is approved; otherwise it starts planning.

- Machine settings are in `~/.config/sluis/config.json` (flow adapter and its paths, `agentCommand`, `browserApp`). Never commit that file's contents: it holds local paths.
- Tab state is `~/.sluis/tabs.json`; each tab's context file is `~/.sluis/context/<KEY>.md`, passed to the terminal as `SLUIS_CONTEXT`.
- The order of `openTab` matters: the workspace is focused first, so the new windows land on it.
- A Claude session in a tab gets its context through a `SessionStart` hook that runs `sluis session-context`; the hook entry lives in the protected `~/.claude/settings.json`. Keep that command silent when `SLUIS_CONTEXT` is unset and keep it reading only the context folder.
- The same file has `Stop`, `Notification` and `UserPromptSubmit` hooks that run `sluis session-event stopped|asked|working` (async, only when `SLUIS_CONTEXT` is set). They write `<state>/sessions/<KEY>.json`, which makes a working tab show as waiting for you. The command must stay silent and always exit 0, so a hook never breaks the agent's turn.
- `tabs --alfred` must stay fast (Alfred reruns it every second): it reads local files only, never the tracker.

Every commit and every push runs `pnpm check` first (`.githooks/pre-commit` and `.githooks/pre-push`, switched on by `pnpm install`). `lint-fixtures/` breaks rules on purpose for the architecture test; normal lint ignores it, so never put real code there. It checks the files as they are on disk, not only what is staged. Never commit with `--no-verify`.

TypeScript is pinned to 6 and ESLint to 9: typescript-eslint does not support TypeScript 7 and eslint-plugin-import does not support ESLint 10 (checked 2026-12-08).


### The app

`app/` is the menu bar app (Electron): a tray icon with the number of tabs that need you, and the panel on ctrl+cmd+space. It holds no logic. It runs the bundled CLI (`tabs --json`, `open`, `close --check`, `close --force`) through Electron's own Node, and imports only types from `src`. A change the panel needs goes into the CLI first. Every `sluis open` writes its steps to `~/.sluis/progress/<KEY>.jsonl`; `app/overlay.ts` watches that folder and shows the loading screen for each new run, whoever started it (panel, terminal or agent); the step ids are `OPEN_STEPS` in the workspace domain, and the session step finishes when `session-context` writes its marker. The renderer builds the DOM with `textContent`, never HTML strings: ticket titles come from the tracker. `app/icon/draw.ts` draws the icons; rerun it with `pnpm exec tsx app/icon/draw.ts` and rebuild `icon.icns` after changing it.
## Architecture

```
src/
├── domains/<name>/   # one public file each: index.ts
├── ports/            # interfaces the core defines, e.g. flow.ts
├── adapters/<port>/<name>/   # one implementation of a port
└── cli/              # the only place that wires an adapter to a port
```

Six rules, all enforced by ESLint. The allowed directions are in `architecture.js`.

1. A domain imports another domain only through its `index.ts`.
2. Dependencies run one way: `workspace` and `status` may use `task`, `gate` and `review`; `review` may use `task` and `gate`; `task` may use `gate`; `gate` imports no other domain.
3. Domains import ports, never adapters. Only `src/cli` wires an adapter to a port.
4. An adapter imports its own port and nothing from a domain or another adapter.
5. No flow-specific name (`/flow:start`, the plugin's paths) outside `src/adapters/flow/`.
6. No import cycles.

`test/architecture.test.ts` breaks each rule on purpose and expects the exact lint error. When you add a domain, a port or a rule, add its failing case there first.

## The gate hook

`dist/hook.mjs` runs as a Claude Code `PreToolUse` hook before every Bash, Edit and Write call, in every session. The rules are in `src/domains/gate/`, the cases in `test/gate/decide.test.ts` and `test/gate/shell-writes.test.ts`.

- Never allowed: a push to a base branch (`main`, `master`, `develop`), forced or not, except a plain push in a repository listed in `~/.sluis/gate.json` (`directPushRepos`, protected; this repo is one, so here you commit and push to `main`); rewriting or deleting a base branch stays blocked there too. Also never: merging a pull request, skipping git hooks (`--no-verify`, `git commit -n`, changing `core.hooksPath`), running `sluis approve`.
- Needs `sluis approve ready <ticket>`: marking a pull request ready, or opening one that is not a draft.
- Needs `sluis approve handoff <ticket>`: moving a ticket to its review state. Switched off on this machine: `~/.sluis/gate.json` lists `handoff` under `withoutApproval`.
- Needs `sluis approve forcePush <ticket>`: a force push (`--force`, `--force-with-lease`, `-f`, a `+` refspec) to a branch that is not a base branch. One push, valid for 15 minutes. The ticket comes from the target branch's name.
- Needs `sluis approve protectedEdit sluis`: changing the gate code, its tests, the lint setup, `dist/`, `src/cli/setup.ts`, `src/cli/hook.ts`, `.githooks/`, `~/.sluis/` or `~/.claude/settings.json`. Valid for 30 minutes. This counts for a shell command that writes there too (redirect, `tee`, `cp`, `sed -i`, `node -e`); reading is free.
- Automatic: commits, a push to the ticket's own branch, a draft pull request.

The developer can switch an approval gate off in `~/.sluis/gate.json` (`withoutApproval`, protected): `ticketWrite`, `criteriaChange`, `ready`, `handoff` or `forcePush`. `protectedEdit` is ignored there, and rules that are never allowed cannot be switched off.

Only the developer runs `sluis approve`, in their own terminal; it refuses to run without one. When the hook blocks you, stop and ask. Do not try another route.

The hook reads the built file, so run `pnpm build` (part of `pnpm check`) after a change to the gate. When it cannot read a command for certain (an unreadable push target, another repository, an alias defined inline), it blocks; heredoc bodies are read as text. It checks the text of a command, so it stops an agent that follows instructions, not one that hides a command on purpose; branch protection on the remote is the backstop.

## Hard lines

- Never change `architecture.js`, `eslint.config.js`, `test/architecture.test.ts` or anything under `src/domains/gate/` without the developer's explicit approval in the conversation. Ask first, say what changes and why.
- Never loosen a lint rule to make code pass. Inline disable comments are switched off (`noInlineConfig`).
- Never run `git add`, `git commit` or `git push`. Propose a commit message instead.
- A gate is plain code. No model call decides whether an action is allowed.

## Style

Lowercase kebab-case files, named exports only, `type` not `interface`, no enums, no `any`, no comments unless they state a constraint the code cannot express. Test behavior, not glue.
