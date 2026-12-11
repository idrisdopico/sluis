import { describe, expect, it } from 'vitest';

import { DOCK_ROOM, nudged } from '../../app/window-nudge';

const display = { bounds: { x: 0, y: 0, width: 1512, height: 982 }, workArea: { x: 0, y: 32, width: 1440, height: 950 } };

describe('nudged', () => {
  it('moves a window under the dock to just right of it, keeping its size', () => {
    expect(nudged({ x: 20, y: 100, width: 800, height: 600 }, display)).toEqual({ x: DOCK_ROOM, y: 100, width: 800, height: 600 });
  });

  it('narrows a window that would then run past the usable right edge', () => {
    expect(nudged({ x: 0, y: 32, width: 1440, height: 950 }, display)).toEqual({
      x: DOCK_ROOM,
      y: 32,
      width: 1440 - DOCK_ROOM,
      height: 950,
    });
  });

  it('leaves a window that is clear of the dock', () => {
    expect(nudged({ x: DOCK_ROOM, y: 100, width: 800, height: 600 }, display)).toBeUndefined();
  });

  it('leaves a window on another screen', () => {
    const other = { bounds: { x: 1512, y: 0, width: 1920, height: 1080 }, workArea: { x: 1512, y: 25, width: 1920, height: 1055 } };
    expect(nudged({ x: 20, y: 100, width: 800, height: 600 }, other)).toBeUndefined();
  });

  it('works on a dock screen that is not at the origin', () => {
    const right = { bounds: { x: 1512, y: 0, width: 1920, height: 1080 }, workArea: { x: 1512, y: 25, width: 1920, height: 1055 } };
    expect(nudged({ x: 1512, y: 25, width: 1920, height: 1055 }, right)).toEqual({
      x: 1512 + DOCK_ROOM,
      y: 25,
      width: 1920 - DOCK_ROOM,
      height: 1055,
    });
  });
});
