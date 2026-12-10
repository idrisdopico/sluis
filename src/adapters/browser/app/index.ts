import { execFileSync } from 'node:child_process';

import type { Browser } from '../../../ports/browser';

export function createAppBrowser(appName: string): Browser {
  return {
    openWindow: url => {
      execFileSync('open', ['-na', appName, '--args', '--new-window', url], { stdio: 'ignore', timeout: 20000 });
    },
  };
}
