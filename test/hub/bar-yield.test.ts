import { describe, expect, it } from 'vitest';

import { DWELL_MS, RETURN_PX, barYield } from '../../app/bar-yield';

describe('barYield', () => {
  it('hides the bar once the pointer has rested on the top edge', () => {
    const touched = barYield({ hidden: false }, 0, 1000);
    expect(touched).toEqual({ hidden: false, atEdgeSince: 1000 });
    expect(barYield(touched, 0, 1000 + DWELL_MS - 1).hidden).toBe(false);
    expect(barYield(touched, 0, 1000 + DWELL_MS)).toEqual({ hidden: true });
  });

  it('keeps the bar for a quick touch of the edge on the way to a tab', () => {
    const touched = barYield({ hidden: false }, 0, 1000);
    const onTab = barYield(touched, 12, 1100);
    expect(onTab).toEqual({ hidden: false });
    expect(barYield(onTab, 0, 1000 + DWELL_MS).hidden).toBe(false);
  });

  it('stays hidden while the pointer is in the menu bar, and returns well below it', () => {
    expect(barYield({ hidden: true }, 20, 5000).hidden).toBe(true);
    expect(barYield({ hidden: true }, RETURN_PX, 5000).hidden).toBe(true);
    expect(barYield({ hidden: true }, RETURN_PX + 1, 5000)).toEqual({ hidden: false });
  });

  it('shows the bar while the pointer is on another screen', () => {
    expect(barYield({ hidden: true }, undefined, 5000)).toEqual({ hidden: false });
    expect(barYield({ hidden: false, atEdgeSince: 1 }, undefined, 5000)).toEqual({ hidden: false });
  });
});
