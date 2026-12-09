// macOS keeps a menu bar item's place across restarts only for an item with a fixed GUID.
// Without one, every start adds it as new at the far left, which a menu bar manager such
// as Ice counts as hidden. Never change this value: the place you gave the item is tied to it.
export const TRAY_GUID = '6f1b9c2e-4d7a-4e8b-9a35-2c0d7e1f5a42';
