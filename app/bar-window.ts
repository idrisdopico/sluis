import type { BrowserWindowConstructorOptions, Rectangle } from 'electron';

export type ScreenArea = { width: number; height: number; top: number; left: number; right: number };

export type BarLayout =
  | { kind: 'notch'; left: number; right: number }
  | { kind: 'flat' };

export type BarPlacement = { bounds: Rectangle; layout: BarLayout };

type DisplayLike = { bounds: Rectangle };

const MARGIN = 8;
const FLAT_TOP = 6;
const FLAT_HEIGHT = 32;

// What `osascript -l JavaScript` prints for each NSScreen: its size, the strip macOS keeps
// above windows (`safeAreaInsets.top`) and the room left and right of a notch.
export const SCREENS_SCRIPT = `ObjC.import('AppKit');
const screens = $.NSScreen.screens;
const out = [];
for (let i = 0; i < screens.count; i++) {
  const s = screens.objectAtIndex(i);
  out.push({ width: s.frame.size.width, height: s.frame.size.height, top: s.safeAreaInsets.top,
    left: s.auxiliaryTopLeftArea.size.width, right: s.auxiliaryTopRightArea.size.width });
}
JSON.stringify(out);`;

const isArea = (value: unknown): value is ScreenArea =>
  typeof value === 'object' &&
  value !== null &&
  ['width', 'height', 'top', 'left', 'right'].every(key => typeof Reflect.get(value, key) === 'number');

export function parseScreens(output: string): ScreenArea[] {
  try {
    const value: unknown = JSON.parse(output);
    return Array.isArray(value) ? value.filter(isArea) : [];
  } catch {
    return [];
  }
}

// On a notch screen the bar fills the strip beside the notch, where no window goes; elsewhere
// it is a capsule at the top. The sizes are macOS's own, never guessed.
export function barPlacement(display: DisplayLike, screens: readonly ScreenArea[]): BarPlacement {
  const { x, y, width } = display.bounds;
  const area = screens.find(s => s.width === width && s.height === display.bounds.height && s.left > 0 && s.right > 0 && s.top > 0);
  if (area !== undefined) {
    return {
      bounds: { x, y, width, height: Math.round(area.top) },
      layout: { kind: 'notch', left: Math.floor(area.left), right: Math.floor(area.right) },
    };
  }
  return { bounds: { x: x + MARGIN, y: y + FLAT_TOP, width: width - 2 * MARGIN, height: FLAT_HEIGHT }, layout: { kind: 'flat' } };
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
    enableLargerThanScreen: true,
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
