import { describe, expect, it } from 'vitest';

import { live } from '../../app/live-window';

describe('live', () => {
  it('gives back a window that is still open', () => {
    const window = { isDestroyed: () => false };
    expect(live(window)).toBe(window);
  });

  it('gives nothing for a window that closed meanwhile, or none at all', () => {
    expect(live({ isDestroyed: () => true })).toBeUndefined();
    expect(live(undefined)).toBeUndefined();
  });
});
