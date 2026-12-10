import { execFileSync } from 'node:child_process';

import type { Browser } from '../../../ports/browser';

// Dia ignores Chromium's --new-window flag, so the window is made over AppleScript.
// No `activate`: it would raise Dia's last window, and AeroSpace would follow it to
// that window's workspace. Switching profile swaps the active tab, so the URL is set
// only after the switch has settled.
const TIMEOUT_MS = 20000;

const SCRIPT = `
on run argv
  tell application "Dia"
    set newWindow to make new window
    if (count of argv) > 1 then
      focus profile (item 2 of argv) of newWindow
      delay 0.5
    end if
    set URL of active tab of newWindow to (item 1 of argv)
  end tell
end run
`;

export function createDiaBrowser(profile?: string): Browser {
  return {
    openWindow: url => {
      const args = profile !== undefined ? [url, profile] : [url];
      try {
        execFileSync('osascript', ['-e', SCRIPT, ...args], { stdio: ['ignore', 'ignore', 'pipe'], timeout: TIMEOUT_MS });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ETIMEDOUT') throw error;
        throw new Error(`Dia did not open a window within ${TIMEOUT_MS / 1000} seconds. Check that it is not waiting on a dialog.`);
      }
    },
  };
}
