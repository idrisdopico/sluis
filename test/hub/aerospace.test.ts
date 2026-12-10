import { describe, expect, it } from 'vitest';

import { idsOn, parseWindows } from '../../src/adapters/windows/aerospace';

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

describe("the hub's own app", () => {
  const json = JSON.stringify([
    { 'window-id': 1, workspace: 'ABC-1', 'app-name': 'iTerm2', 'window-title': 'ABC-1' },
    { 'window-id': 2, workspace: 'ABC-1', 'app-name': 'Sluis', 'window-title': 'Sluis bar' },
  ]);

  it('has no window among a tab\'s windows: not listed, counted or closed with the tab', () => {
    const windows = parseWindows(json, 'Sluis');
    expect(windows.map(window => window.app)).toEqual(['iTerm2']);
    expect(idsOn(windows, 'ABC-1')).toEqual(['1']);
  });

  it('leaves a workspace that holds only its bar empty, so the tab can be dropped', () => {
    const only = JSON.stringify([{ 'window-id': 2, workspace: 'ABC-1', 'app-name': 'Sluis', 'window-title': 'Sluis bar' }]);
    expect(idsOn(parseWindows(only, 'Sluis'), 'ABC-1')).toEqual([]);
  });
});
