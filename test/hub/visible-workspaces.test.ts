import { describe, expect, it } from 'vitest';

import { focusedOf, parseVisible, shownOn } from '../../app/visible-workspaces';

const two = 'main|Built-in Retina Display|false\nABC-1|Studio Display|true\n';

describe('visible workspaces', () => {
  it('reads one workspace per monitor and which has focus', () => {
    expect(parseVisible(two)).toEqual([
      { workspace: 'main', monitor: 'Built-in Retina Display', focused: false },
      { workspace: 'ABC-1', monitor: 'Studio Display', focused: true },
    ]);
    expect(focusedOf(parseVisible(two))).toBe('ABC-1');
  });

  it('gives the bar the workspace on its own screen, not the focused one', () => {
    expect(shownOn(parseVisible(two), 'Built-in Retina Display')).toBe('main');
  });

  it('falls back on the focused workspace for a screen it does not know', () => {
    expect(shownOn(parseVisible(two), 'Projector')).toBe('ABC-1');
  });

  it('reads empty or broken output as nothing', () => {
    expect(parseVisible('')).toEqual([]);
    expect(focusedOf(parseVisible('garbage'))).toBeUndefined();
  });
});
