import { describe, expect, it } from 'vitest';

import { parseWindows } from '../../src/adapters/windows/aerospace';

describe('parseWindows', () => {
  it('reads the windows AeroSpace lists as JSON', () => {
    const json = JSON.stringify([
      { 'window-id': 19646, workspace: 'ABC-1', 'app-name': 'Code', 'window-title': 'index.ts — shop' },
      { 'window-id': 19979, workspace: 'main', 'app-name': 'Dia', 'window-title': '' },
    ]);

    expect(parseWindows(json)).toEqual([
      { id: '19646', workspace: 'ABC-1', app: 'Code', title: 'index.ts — shop' },
      { id: '19979', workspace: 'main', app: 'Dia', title: '' },
    ]);
  });

  it('skips entries without an id or a workspace', () => {
    const json = JSON.stringify([{ 'app-name': 'Code' }, { 'window-id': 1 }, null, 'x']);

    expect(parseWindows(json)).toEqual([]);
  });
});
