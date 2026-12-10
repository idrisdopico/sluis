import { describe, expect, it } from 'vitest';

import { barPlacement, barWindowOptions, parseScreens } from '../../app/bar-window';

const laptop = { bounds: { x: 0, y: 0, width: 1512, height: 982 } };
const notch = { width: 1512, height: 982, top: 32, left: 663.5, right: 663.5 };

describe('barPlacement', () => {
  it('fills the strip beside the notch, as high as macOS keeps it free', () => {
    expect(barPlacement(laptop, [notch])).toEqual({
      bounds: { x: 0, y: 0, width: 1512, height: 32 },
      layout: { kind: 'notch', left: 663, right: 663 },
    });
  });

  it('is a capsule at the top of a screen without a notch', () => {
    const external = { bounds: { x: 1512, y: -200, width: 2560, height: 1440 } };
    expect(barPlacement(external, [notch, { width: 2560, height: 1440, top: 0, left: 0, right: 0 }])).toEqual({
      bounds: { x: 1520, y: -194, width: 2544, height: 32 },
      layout: { kind: 'flat' },
    });
  });

  it('is a capsule when the screens cannot be read', () => {
    expect(barPlacement(laptop, []).layout).toEqual({ kind: 'flat' });
  });
});

describe('parseScreens', () => {
  it('keeps only well-formed screens', () => {
    expect(parseScreens(JSON.stringify([notch, { width: 'x' }]))).toEqual([notch]);
    expect(parseScreens('')).toEqual([]);
    expect(parseScreens('{"width":1}')).toEqual([]);
  });
});

describe('barWindowOptions', () => {
  const options = barWindowOptions({ x: 0, y: 0, width: 1512, height: 32 }, '/app/preload.cjs');

  it('never takes focus from the window you work in', () => {
    expect(options).toMatchObject({ focusable: false, show: false, type: 'panel', transparent: true });
  });

  it('keeps the page and its clock running while it is never focused', () => {
    expect(options.webPreferences).toMatchObject({ backgroundThrottling: false, contextIsolation: true, sandbox: true });
  });
});
