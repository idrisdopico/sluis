import type { BrowserWindowConstructorOptions, Rectangle } from 'electron';

type DisplayLike = { bounds: Rectangle; workArea: Rectangle };

// Wide enough for the dock and what slides out of it: callouts and fanned-out sessions.
// The page lets clicks through everywhere but on those.
export const DOCK_WINDOW_WIDTH = 440;

// Down the left edge of the screen, within the room macOS gives windows.
export function dockBounds(display: DisplayLike): Rectangle {
  const { y, height } = display.workArea;
  return { x: display.bounds.x, y, width: DOCK_WINDOW_WIDTH, height };
}

export function barWindowOptions(bounds: Rectangle, preload: string): BrowserWindowConstructorOptions {
  return {
    ...bounds,
    show: false,
    frame: false,
    type: 'panel',
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      // Never focused, always shown: Chromium would otherwise pause the page and its clock.
      backgroundThrottling: false,
    },
  };
}
