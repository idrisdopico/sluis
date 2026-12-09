import type { BrowserWindowConstructorOptions, Rectangle } from 'electron';

// Kept apart from Electron itself so `pnpm test` can check the settings the overlay relies on.
export function overlayWindowOptions(bounds: Rectangle, preload: string): BrowserWindowConstructorOptions {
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
    enableLargerThanScreen: true,
    vibrancy: 'fullscreen-ui',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      // It never takes focus, so Chromium can treat it as a background window and pause its
      // page: the card then stays empty while the open runs.
      backgroundThrottling: false,
    },
  };
}
