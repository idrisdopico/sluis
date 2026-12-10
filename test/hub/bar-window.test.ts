import { describe, expect, it } from 'vitest';

import { DOCK_WINDOW_WIDTH, barWindowOptions, dockBounds } from '../../app/bar-window';

describe('dockBounds', () => {
  it('runs down the left edge, within the room macOS gives windows', () => {
    const laptop = { bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 32, width: 1469, height: 950 } };
    expect(dockBounds(laptop)).toEqual({ x: 0, y: 32, width: DOCK_WINDOW_WIDTH, height: 950 });
  });

  it('starts at the left edge of a screen that is not the first', () => {
    const external = { bounds: { x: 1512, y: -200, width: 2560, height: 1440 }, workArea: { x: 1512, y: -200, width: 2560, height: 1440 } };
    expect(dockBounds(external)).toEqual({ x: 1512, y: -200, width: DOCK_WINDOW_WIDTH, height: 1440 });
  });
});

describe('barWindowOptions', () => {
  const options = barWindowOptions({ x: 0, y: 32, width: DOCK_WINDOW_WIDTH, height: 950 }, '/app/preload.cjs');

  it('never takes focus from the window you work in', () => {
    expect(options).toMatchObject({ focusable: false, show: false, type: 'panel', transparent: true });
  });

  it('keeps the page and its clock running while it is never focused', () => {
    expect(options.webPreferences).toMatchObject({ backgroundThrottling: false, contextIsolation: true, sandbox: true });
  });
});
