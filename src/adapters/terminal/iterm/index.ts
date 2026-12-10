import { execFileSync } from 'node:child_process';

import type { Terminal, TerminalLaunch } from '../../../ports/terminal';

const TIMEOUT_MS = 20000;

const SCRIPT = `
on run argv
  tell application "iTerm"
    activate
    set newWindow to (create window with default profile)
    tell current session of newWindow
      set name to (item 1 of argv)
      write text (item 2 of argv)
    end tell
  end tell
end run
`;

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

export function shellLine({ dir, command, env }: TerminalLaunch): string {
  const exports = Object.entries(env).map(([key, value]) => `export ${key}=${shellQuote(value)}`);
  return [`cd ${shellQuote(dir)}`, ...exports, command].join(' && ');
}

export function createIterm(): Terminal {
  return {
    appName: 'iTerm2',
    openWindow: launch => {
      try {
        execFileSync('osascript', ['-e', SCRIPT, launch.title, shellLine(launch)], {
          stdio: ['ignore', 'ignore', 'pipe'],
          timeout: TIMEOUT_MS,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ETIMEDOUT') throw error;
        throw new Error(`iTerm did not open a window within ${TIMEOUT_MS / 1000} seconds. Check that it is not waiting on a dialog.`);
      }
    },
  };
}
