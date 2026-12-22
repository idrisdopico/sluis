import { execFileSync } from 'node:child_process';

import type { AppWindow, WindowManager } from '../../../ports/windows';

const TIMEOUT_MS = 5000;

function aerospace(args: string[]): string {
  try {
    return execFileSync('aerospace', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    throw new Error(
      code === 'ENOENT'
        ? 'AeroSpace is not installed: brew install --cask nikitabobko/tap/aerospace'
        : code === 'ETIMEDOUT'
          ? `AeroSpace did not answer within ${TIMEOUT_MS / 1000} seconds. Check that it is running, then try again.`
          : `aerospace ${args.join(' ')} failed: ${String(error)}`,
    );
  }
}

const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

// The hub's own app has windows too (its bar sits on the workspace you are on). They are
// never a tab's windows: not listed, not counted, not closed with the tab.
export function parseWindows(json: string, ownApp?: string): AppWindow[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const row = entry as Record<string, unknown>;
    const id = text(row['window-id']);
    const workspace = text(row.workspace);
    if (id === '' || workspace === '') return [];
    const app = text(row['app-name']);
    if (ownApp !== undefined && app === ownApp) return [];
    return [{ id, workspace, app, title: text(row['window-title']) }];
  });
}

export function idsOn(windows: readonly AppWindow[], workspace: string): string[] {
  return windows.filter(window => window.workspace === workspace).map(window => window.id);
}

export function createAerospace(ownApp?: string): WindowManager {
  const windows = (): AppWindow[] =>
    parseWindows(
      aerospace(['list-windows', '--all', '--json', '--format', '%{window-id} %{workspace} %{app-name} %{window-title}']),
      ownApp,
    );
  return {
    focusWorkspace: name => {
      aerospace(['workspace', name]);
    },
    focusWindow: id => {
      aerospace(['focus', '--window-id', id]);
    },
    windows,
    moveWindow: (id, workspace) => {
      aerospace(['move-node-to-workspace', '--window-id', id, workspace]);
    },
    focusedWorkspace: () => aerospace(['list-workspaces', '--focused']).trim(),
    visibleWorkspaces: () =>
      aerospace(['list-workspaces', '--monitor', 'all', '--visible'])
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== ''),
    focusedWindow: () => aerospace(['list-windows', '--focused', '--format', '%{window-id}']).trim() || undefined,
    workspaces: () =>
      aerospace(['list-workspaces', '--all'])
        .split('\n')
        .map(line => line.trim())
        .filter(line => line !== ''),
    windowCount: name => idsOn(windows(), name).length,
    closeWorkspace: name => {
      const ids = idsOn(windows(), name);
      for (const id of ids) aerospace(['close', '--window-id', id]);
      return ids.length;
    },
  };
}
