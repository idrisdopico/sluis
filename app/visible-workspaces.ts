export type Visible = { workspace: string; monitor: string; focused: boolean };

// The format the app asks for: `%{workspace}|%{monitor-name}|%{workspace-is-focused}`.
export const VISIBLE_ARGS = [
  'list-workspaces',
  '--monitor',
  'all',
  '--visible',
  '--format',
  '%{workspace}|%{monitor-name}|%{workspace-is-focused}',
];

export function parseVisible(output: string): Visible[] {
  return output.split('\n').flatMap(line => {
    const [workspace = '', monitor = '', focused = ''] = line.trim().split('|');
    return workspace === '' ? [] : [{ workspace, monitor, focused: focused === 'true' }];
  });
}

export function focusedOf(visible: readonly Visible[]): string | undefined {
  return visible.find(entry => entry.focused)?.workspace;
}

// AeroSpace shows one workspace per monitor; the bar belongs to the one on its own screen.
export function shownOn(visible: readonly Visible[], monitor: string): string | undefined {
  return visible.find(entry => entry.monitor === monitor)?.workspace ?? focusedOf(visible);
}
