import { describe, expect, it } from 'vitest';

import { TRAY_GUID } from '../../app/tray-options';

describe('TRAY_GUID', () => {
  it('stays the same across releases, so the menu bar item keeps its place', () => {
    expect(TRAY_GUID).toBe('6f1b9c2e-4d7a-4e8b-9a35-2c0d7e1f5a42');
  });
});
