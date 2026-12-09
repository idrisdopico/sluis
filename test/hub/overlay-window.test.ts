import { describe, expect, it } from 'vitest';

import { overlayWindowOptions } from '../../app/overlay-window';

describe('overlayWindowOptions', () => {
  const options = overlayWindowOptions({ x: 0, y: 0, width: 1440, height: 900 }, '/app/preload.cjs');

  it('keeps the page running while the overlay is not the focused window', () => {
    expect(options.webPreferences?.backgroundThrottling).toBe(false);
  });

  it('never takes the focus of the windows opening behind it', () => {
    expect(options).toMatchObject({ focusable: false, show: false, type: 'panel' });
  });

  it('keeps the page isolated from Node', () => {
    expect(options.webPreferences).toMatchObject({ contextIsolation: true, sandbox: true });
  });
});
