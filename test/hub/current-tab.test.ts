import { describe, expect, it } from 'vitest';

import { isCurrent } from '../../app/current-tab';

describe('isCurrent', () => {
  it('trusts the workspace the app just read over a tab list that may be old', () => {
    expect(isCurrent({ workspace: 'ABC-2', current: false }, 'ABC-2')).toBe(true);
    expect(isCurrent({ workspace: 'ABC-1', current: true }, 'ABC-2')).toBe(false);
  });

  it('falls back to the tab list when the app could not read the workspace', () => {
    expect(isCurrent({ workspace: 'ABC-1', current: true }, undefined)).toBe(true);
  });
});

