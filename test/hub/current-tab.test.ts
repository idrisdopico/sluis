import { describe, expect, it } from 'vitest';

import { isCurrent, startRow } from '../../app/current-tab';

const tab = (workspace: string, current = false) => ({ kind: 'tab' as const, tab: { workspace, current } });

describe('isCurrent', () => {
  it('trusts the workspace the app just read over a tab list that may be old', () => {
    expect(isCurrent({ workspace: 'ABC-2', current: false }, 'ABC-2')).toBe(true);
    expect(isCurrent({ workspace: 'ABC-1', current: true }, 'ABC-2')).toBe(false);
  });

  it('falls back to the tab list when the app could not read the workspace', () => {
    expect(isCurrent({ workspace: 'ABC-1', current: true }, undefined)).toBe(true);
  });
});

describe('startRow', () => {
  it('starts on the tab you are on', () => {
    expect(startRow([tab('ABC-1'), tab('ABC-2')], 'ABC-2')).toBe(1);
  });

  it('starts on the main row on main', () => {
    expect(startRow([{ kind: 'new' as const }, { kind: 'main' as const }, tab('ABC-1')], 'main')).toBe(1);
  });

  it('starts at the top on a workspace without a tab', () => {
    expect(startRow([tab('ABC-1'), tab('ABC-2')], 'main')).toBe(0);
    expect(startRow([{ kind: 'main' as const }, tab('ABC-1')], 'ABC-9')).toBe(0);
    expect(startRow([{ kind: 'main' as const }, tab('ABC-1', true)], undefined)).toBe(1);
  });
});
