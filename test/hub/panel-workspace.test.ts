import { describe, expect, it } from 'vitest';

import { moveToFocusedArgs } from '../../app/panel-workspace';

describe('moveToFocusedArgs', () => {
  it('moves the panel window to the workspace you are on', () => {
    expect(moveToFocusedArgs('window:20295:0', 'GAMES-2759')).toEqual([
      'move-node-to-workspace',
      '--window-id',
      '20295',
      'GAMES-2759',
    ]);
  });

  it('does nothing without a window id or a focused workspace', () => {
    expect(moveToFocusedArgs('screen:1:0', 'main')).toBeUndefined();
    expect(moveToFocusedArgs('window:20295:0', undefined)).toBeUndefined();
  });
});
