import { execFileSync } from 'node:child_process';

import type { WindowManager } from '../../../ports/windows';

function aerospace(args: string[]): string {
  try {
    return execFileSync('aerospace', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    const missing = (error as NodeJS.ErrnoException).code === 'ENOENT';
    throw new Error(
      missing
        ? 'AeroSpace is not installed: brew install --cask nikitabobko/tap/aerospace'
        : `aerospace ${args.join(' ')} failed: ${String(error)}`,
    );
  }
}

function windowIds(workspace: string): string[] {
  return aerospace(['list-windows', '--workspace', workspace, '--format', '%{window-id}'])
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '');
}

export function createAerospace(): WindowManager {
  return {
    focusWorkspace: name => {
      aerospace(['workspace', name]);
    },
    workspaces: () =>
      aerospace(['list-workspaces', '--all'])
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== ''),
    windowCount: name => windowIds(name).length,
    closeWorkspace: name => {
      const ids = windowIds(name);
      for (const id of ids) aerospace(['close', '--window-id', id]);
      return ids.length;
    },
  };
}
