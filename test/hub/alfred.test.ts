import { describe, expect, it } from 'vitest';

import { alfredItems, stageBar } from '../../src/cli/alfred';
import type { TabView } from '../../src/domains/status';
import { taskFrom } from '../../src/domains/task';

const view = (ticket: string, title: string): TabView => ({
  task: taskFrom({ ticket, progress: 'reviewing', planApproved: true, question: 'Review the draft PR' }),
  title,
  workspace: ticket,
  windows: [],
  current: false,
  status: 'waiting',
  detail: 'Review the draft PR',
});

describe('alfredItems', () => {
  const views = [view('ABC-1', 'Promo row corner icon'), view('ABC-2', 'Spotlight spacing')];

  it('lists every tab with its status, stage and hotkey, and asks Alfred to refresh', () => {
    const result = alfredItems(views, '');

    expect(result.rerun).toBe(1);
    expect(result.items[0]).toMatchObject({
      title: 'ABC-1  Promo row corner icon',
      subtitle: 'Waiting for you · Review the draft PR · ●●●○ review  ⌥1',
      arg: 'ABC-1',
    });
  });

  it('filters by key or title', () => {
    expect(alfredItems(views, 'spot').items.map(i => i.arg)).toEqual(['ABC-2']);
  });

  it('offers a new tab for a key that has none, ahead of the matches', () => {
    expect(alfredItems(views, 'abc-9').items[0]).toMatchObject({
      title: 'Open new tab for ABC-9',
      arg: 'ABC-9',
      valid: true,
    });
  });

  it('shows a disabled hint when nothing matches', () => {
    expect(alfredItems(views, 'zzz').items).toEqual([
      expect.objectContaining({ title: 'No tab matches', valid: false }),
    ]);
  });
});

describe('stageBar', () => {
  it('fills the stages reached so far', () => {
    expect(stageBar(0)).toBe('●○○○');
    expect(stageBar(3)).toBe('●●●●');
  });
});
