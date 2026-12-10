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

function windowIds(workspace: string): string[] {
  return aerospace(['list-windows', '--workspace', workspace, '--format', '%{window-id}'])
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '');
}

const text = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export function parseWindows(json: string): AppWindow[] {
  const parsed: unknown = JSON.parse(json);
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return [];
    const row = entry as Record<string, unknown>;
    const id = text(row['window-id']);
    const workspace = text(row.workspace);
    if (id === '' || workspace === '') return [];
    return [{ id, workspace, app: text(row['app-name']), title: text(row['window-title']) }];
  });
}

export function createAerospace(): WindowManager {
  return {
    focusWorkspace: name => {
      aerospace(['workspace', name]);
    },
    focusWindow: id => {
      aerospace(['focus', '--window-id', id]);
    },
    windows: () =>
      parseWindows(
        aerospace(['list-windows', '--all', '--json', '--format', '%{window-id} %{workspace} %{app-name} %{window-title}']),
      ),
    moveWindow: (id, workspace) => {
      aerospace(['move-node-to-workspace', '--window-id', id, workspace]);
    },
    focusedWorkspace: () => aerospace(['list-workspaces', '--focused']).trim(),
    focusedWindow: () => aerospace(['list-windows', '--focused', '--format', '%{window-id}']).trim() || undefined,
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
