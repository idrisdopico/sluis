import { describe, expect, it } from 'vitest';

import {
  CALLOUT_MS,
  DIVIDER_PX,
  GAP_PX,
  TILE_PX,
  calloutShown,
  calloutsSeen,
  nextCalloutEnd,
  clockText, columnHeight,
  dateText,
  dockView,
  mostUrgent,
  shortName,
} from '../../app/bar-model';
import type { TabStatus, TabView } from '../../src/domains/status';
import { taskFrom } from '../../src/domains/task';

const view = (ticket: string, status: TabStatus, extra: Partial<TabView> = {}): TabView => ({
  task: taskFrom({ ticket, progress: 'building', planApproved: true }),
  title: `${ticket} title`,
  workspace: ticket,
  windows: [],
  current: false,
  status,
  detail: status === 'waiting' ? 'Approve the plan' : 'Building',
  ...extra,
});

const TALL = 2000;

describe('shortName', () => {
  it('takes the first word that says something, cut to four letters', () => {
    expect(shortName('[WEB] Games e2e display ads', 'GAMES-2857')).toBe('e2e');
    expect(shortName('Add the Puzzelfit promo block', 'GAMES-2826')).toBe('puzz');
    expect(shortName('Fix fullscreen on iOS', 'GAMES-2413')).toBe('full');
    expect(shortName('Game play page', 'GAMES-2897')).toBe('play');
    expect(shortName('Games e2e', 'ENTERTAIN-1')).toBe('e2e');
  });

  it('is empty when the title has nothing left', () => {
    expect(shortName('[WEB] Games', 'GAMES-1')).toBe('');
  });
});

describe('dockView', () => {
  it('gives a tile its tab\'s colour', () => {
    const tabs = [view('ABC-1', 'working', { color: 3 }), view('ABC-2', 'working')];
    expect(dockView({ tabs, here: 'main', height: TALL }).tiles.map(tile => tile.color)).toEqual([3, undefined]);
  });

  it('puts a word from the title under a ticket, not under an idea or a session', () => {
    const tabs = [
      view('GAMES-2857', 'working', { title: 'Games e2e display ads' }),
      view('NEW-1', 'working', { draft: 'idea', title: 'Dark mode' }),
    ];
    expect(dockView({ tabs, here: 'main', height: TALL }).tiles.map(tile => tile.short)).toEqual(['e2e', '']);
  });

  it('shows every tab in the given order, a ticket by its number', () => {
    const { tiles, more } = dockView({ tabs: [view('ABC-1', 'working'), view('ABC-23', 'done')], here: 'ABC-1', height: TALL });
    expect(tiles.map(tile => [tile.ticket, tile.label, tile.current, tile.title])).toEqual([
      ['ABC-1', '1', true, 'ABC-1 title'],
      ['ABC-23', '23', false, 'ABC-23 title'],
    ]);
    expect(more).toBeUndefined();
  });

  it('gives ideas and sessions no label: they show an icon', () => {
    const tabs = [view('NEW-1', 'working', { draft: 'idea' }), view('SESSION-1', 'working', { draft: 'session' })];
    expect(dockView({ tabs, here: 'main', height: TALL }).tiles.map(tile => [tile.kind, tile.label])).toEqual([
      ['idea', ''],
      ['session', ''],
    ]);
  });

  it('marks nothing current on a workspace that is no tab', () => {
    expect(dockView({ tabs: [view('ABC-1', 'working')], here: 'main', height: TALL }).tiles[0]?.current).toBe(false);
  });

  it('falls back on the tab marked current while the workspace is unknown', () => {
    const { tiles } = dockView({ tabs: [view('ABC-1', 'working', { current: true })], here: undefined, height: TALL });
    expect(tiles[0]?.current).toBe(true);
  });

  it('calls out a waiting or failed tab you are not on, and no other', () => {
    const tabs = [
      view('ABC-1', 'waiting'),
      view('ABC-2', 'failed', { detail: 'Open failed' }),
      view('ABC-3', 'working'),
      view('ABC-4', 'waiting'),
      view('ABC-5', 'waiting', { detail: '' }),
    ];
    const { tiles } = dockView({ tabs, here: 'ABC-4', height: TALL });
    expect(tiles.map(tile => tile.callout)).toEqual([true, true, false, false, false]);
  });

  it('starts a group at the first idea and the first session', () => {
    const tabs = [view('ABC-1', 'working'), view('ABC-2', 'done'), view('NEW-1', 'working', { draft: 'idea' }), view('SESSION-1', 'waiting', { draft: 'session' })];
    expect(dockView({ tabs, here: 'main', height: TALL }).tiles.map(tile => tile.groupStart)).toEqual([false, false, true, true]);
  });

  const session = (number: number, status: TabStatus, detail = status === 'waiting' ? 'Approve the plan' : 'Building') => ({
    number,
    windowId: `w-${number}`,
    status,
    detail,
  });

  it('stacks the sessions of one tab into one tile of cards, each with its terminal', () => {
    const tabs = [view('ABC-2', 'waiting', { sessions: [session(1, 'working'), session(2, 'waiting')] }), view('ABC-3', 'done')];
    const { tiles } = dockView({ tabs, here: 'ABC-2', height: TALL });
    expect(tiles.map(tile => [tile.ticket, tile.sessions.length])).toEqual([
      ['ABC-2', 2],
      ['ABC-3', 1],
    ]);
    expect(tiles[0]).toMatchObject({ status: 'waiting', current: true, detail: '2 sessions · 1 needs you', callout: false });
    expect(tiles[0]?.sessions.map(card => [card.number, card.windowId, card.status, card.detail])).toEqual([
      [1, 'w-1', 'working', 'Building'],
      [2, 'w-2', 'waiting', 'Approve the plan'],
    ]);
  });

  it('gives a tab with one terminal one card without a window: a click opens the tab', () => {
    const [tile] = dockView({ tabs: [view('ABC-1', 'working')], here: 'main', height: TALL }).tiles;
    expect(tile?.sessions).toEqual([{ ticket: 'ABC-1', title: 'ABC-1 title', number: 1, status: 'working', detail: 'Building' }]);
  });

  it('says how many sessions of a stack need you', () => {
    const three = [session(1, 'waiting'), session(2, 'failed'), session(3, 'done')];
    expect(dockView({ tabs: [view('ABC-2', 'waiting', { sessions: three })], here: 'main', height: TALL }).tiles[0]?.detail).toBe('3 sessions · 2 need you');
    const calm = [session(1, 'done'), session(2, 'done')];
    expect(dockView({ tabs: [view('ABC-2', 'done', { sessions: calm })], here: 'main', height: TALL }).tiles[0]?.detail).toBe('2 sessions');
  });

  it('measures tiles, gaps and dividers exactly', () => {
    const tabs = [view('ABC-1', 'working'), view('NEW-1', 'working', { draft: 'idea' })];
    const { tiles } = dockView({ tabs, here: 'main', height: TALL });
    expect(columnHeight(tiles)).toBe(2 * TILE_PX + GAP_PX + DIVIDER_PX);
  });

  it('shows every tile when they fit exactly', () => {
    const tabs = [view('ABC-1', 'working'), view('ABC-2', 'working'), view('ABC-3', 'working')];
    const view3 = dockView({ tabs, here: 'main', height: 3 * TILE_PX + 2 * GAP_PX });
    expect(view3.tiles).toHaveLength(3);
    expect(view3.more).toBeUndefined();
  });

  it('puts what does not fit in "+N", with the most urgent status among them', () => {
    const tabs = [view('ABC-1', 'working'), view('ABC-2', 'working'), view('ABC-3', 'done'), view('ABC-4', 'waiting')];
    const { tiles, more } = dockView({ tabs, here: 'main', height: 3 * TILE_PX + 2 * GAP_PX });
    expect(tiles.map(tile => tile.ticket)).toEqual(['ABC-1', 'ABC-2']);
    expect(more).toEqual({ count: 2, status: 'waiting' });
  });

  it('keeps the tile you are on, even at the end of a long list', () => {
    const tabs = Array.from({ length: 20 }, (_, index) => view(`ABC-${index + 1}`, 'working'));
    const { tiles, more } = dockView({ tabs, here: 'ABC-20', height: 4 * TILE_PX + 3 * GAP_PX });
    expect(tiles.map(tile => tile.ticket)).toEqual(['ABC-1', 'ABC-2', 'ABC-20']);
    expect(more?.count).toBe(17);
  });

  it('never makes the column taller than the room, dividers included', () => {
    const tabs = [
      ...Array.from({ length: 10 }, (_, index) => view(`ABC-${index + 1}`, 'working')),
      ...Array.from({ length: 5 }, (_, index) => view(`NEW-${index + 1}`, 'working', { draft: 'idea' })),
      view('SESSION-1', 'working', { draft: 'session' }),
    ];
    for (const height of [100, 300, 500, 700]) {
      const { tiles, more } = dockView({ tabs, here: 'SESSION-1', height });
      const total = columnHeight(tiles) + (more === undefined ? 0 : TILE_PX + GAP_PX);
      expect(total).toBeLessThanOrEqual(height);
      expect(tiles.length + (more?.count ?? 0)).toBe(16);
    }
  });
});

describe('mostUrgent', () => {
  it('ranks waiting, failed, working, done', () => {
    expect(mostUrgent(['done', 'failed', 'working'])).toBe('failed');
    expect(mostUrgent([])).toBeUndefined();
  });
});

describe('dateText', () => {
  it('gives the weekday, day and month in full', () => {
    expect(dateText(new Date(2026, 11, 11, 9, 5), 'en-GB')).toBe('Friday 11 December');
  });
});

describe('clockText', () => {
  it('gives the time in 24 hours', () => {
    expect(clockText(new Date(2026, 11, 10, 14, 32), 'en-GB')).toBe('14:32');
    expect(clockText(new Date(2026, 11, 10, 9, 5), 'en-GB')).toBe('09:05');
  });
});

describe('calloutsSeen', () => {
  const tilesOf = (...tabs: TabView[]) => dockView({ tabs, here: undefined, height: TALL }).tiles;
  const asking = tilesOf(view('ABC-1', 'waiting'), view('ABC-2', 'working'));

  it('shows a note for a while, then hides it', () => {
    const seen = calloutsSeen(asking, new Map(), 0);
    expect(calloutShown(seen, 'ABC-1', CALLOUT_MS - 1)).toBe(true);
    expect(calloutShown(calloutsSeen(asking, seen, CALLOUT_MS), 'ABC-1', CALLOUT_MS)).toBe(false);
    expect(calloutShown(seen, 'ABC-2', 0)).toBe(false);
  });

  it('shows the note again when it changes', () => {
    const seen = calloutsSeen(asking, new Map(), 0);
    const changed = tilesOf(view('ABC-1', 'waiting', { detail: 'Claude stopped' }));
    expect(calloutShown(calloutsSeen(changed, seen, CALLOUT_MS * 2), 'ABC-1', CALLOUT_MS * 2)).toBe(true);
  });

  it('shows the note again when the tab asks again after a break', () => {
    const seen = calloutsSeen(asking, new Map(), 0);
    const settled = calloutsSeen(tilesOf(view('ABC-1', 'working')), seen, 100);
    const again = calloutsSeen(asking, settled, CALLOUT_MS * 2);
    expect(calloutShown(again, 'ABC-1', CALLOUT_MS * 2)).toBe(true);
  });

  it('does not show a note again after a visit to its tab', () => {
    const seen = calloutsSeen(asking, new Map(), 0);
    const onIt = dockView({ tabs: [view('ABC-1', 'waiting')], here: 'ABC-1', height: TALL }).tiles;
    const visited = calloutsSeen(onIt, seen, CALLOUT_MS + 1);
    expect(calloutShown(calloutsSeen(asking, visited, CALLOUT_MS + 2), 'ABC-1', CALLOUT_MS + 2)).toBe(false);
  });

  it('counts a note that starts while you are on its tab as seen', () => {
    const onIt = dockView({ tabs: [view('ABC-1', 'waiting')], here: 'ABC-1', height: TALL }).tiles;
    const visited = calloutsSeen(onIt, new Map(), 0);
    expect(calloutShown(calloutsSeen(asking, visited, 1), 'ABC-1', 1)).toBe(false);
  });

  it('gives the moment the next shown note ends', () => {
    const seen = calloutsSeen(asking, new Map(), 1000);
    expect(nextCalloutEnd(seen, 2000)).toBe(1000 + CALLOUT_MS);
    expect(nextCalloutEnd(seen, 1000 + CALLOUT_MS)).toBeUndefined();
  });
});
