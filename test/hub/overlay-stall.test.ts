import { describe, expect, it } from 'vitest';

import { STALL_MS, isStalled } from '../../app/overlay-stall';

describe('an overlay whose open died', () => {
  const run = { showing: true, ended: false, lastEventAt: 1000 };

  it('counts as stalled once no step arrived for the limit', () => {
    expect(isStalled(run, 1000 + STALL_MS)).toBe(false);
    expect(isStalled(run, 1000 + STALL_MS + 1)).toBe(true);
  });

  it('leaves a run alone that ended or shows nothing', () => {
    expect(isStalled({ ...run, ended: true }, 1000 + STALL_MS + 1)).toBe(false);
    expect(isStalled({ ...run, showing: false }, 1000 + STALL_MS + 1)).toBe(false);
  });
});
