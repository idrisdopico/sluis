// AeroSpace gives every window a workspace, the panel too: the one you were on when it first
// opened. Shown from another workspace, AeroSpace keeps it parked in a corner, off screen.
// So each show first moves it to the workspace you are on. Electron's media source id
// ("window:<id>:0") carries the macOS window id, which is AeroSpace's window id.
export function moveToFocusedArgs(mediaSourceId: string, focused: string | undefined): string[] | undefined {
  const id = /^window:(\d+):/.exec(mediaSourceId)?.[1];
  if (id === undefined || focused === undefined || focused === '') return undefined;
  return ['move-node-to-workspace', '--window-id', id, focused];
}
