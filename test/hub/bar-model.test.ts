import { describe, expect, it } from 'vitest';

import { barView, clockText, mostUrgent, pillWidth } from '../../app/bar-model';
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

const WIDE = 2000;

describe('barView', () => {
  it('shows every tab in the given order, the one you are on with its title', () => {
    const { pills, more } = barView({ tabs: [view('ABC-1', 'working'), view('ABC-3', 'done')], here: 'ABC-1', width: WIDE, notch: false });
    expect(pills.map(pill => [pill.ticket, pill.current, pill.title])).toEqual([
      ['ABC-1', true, 'ABC-1 title'],
      ['ABC-3', false, undefined],
    ]);
    expect(more).toBeUndefined();
  });

  it('marks nothing current on a workspace that is no tab', () => {
    const { pills } = barView({ tabs: [view('ABC-1', 'working')], here: 'main', width: WIDE, notch: false });
    expect(pills[0]?.current).toBe(false);
  });

  it('falls back on the tab marked current while the workspace is unknown', () => {
    const { pills } = barView({ tabs: [view('ABC-1', 'working', { current: true })], here: undefined, width: WIDE, notch: false });
    expect(pills[0]?.current).toBe(true);
  });

  it('gives a waiting or failed tab its own detail as the note, the others none', () => {
    const tabs = [
      view('ABC-1', 'waiting', { detail: 'Approve the plan' }),
      view('ABC-2', 'failed', { detail: 'Open failed' }),
      view('ABC-3', 'working'),
      view('ABC-4', 'done'),
    ];
    const { pills } = barView({ tabs, here: 'main', width: WIDE, notch: false });
    expect(pills.map(pill => pill.note)).toEqual(['Approve the plan', 'Open failed', undefined, undefined]);
  });

  it('gives the tab you are on no note: you see it already', () => {
    const { pills } = barView({ tabs: [view('ABC-1', 'waiting')], here: 'ABC-1', width: WIDE, notch: false });
    expect(pills[0]?.note).toBeUndefined();
  });

  it('starts a group at the first idea and the first session', () => {
    const tabs = [view('ABC-1', 'working'), view('ABC-2', 'done'), view('NEW-1', 'working', { draft: 'idea' }), view('SESSION-1', 'waiting', { draft: 'session' })];
    const { pills } = barView({ tabs, here: 'main', width: WIDE, notch: false });
    expect(pills.map(pill => pill.groupStart)).toEqual([false, false, true, true]);
  });

  it('shows no pills and no "+N" without tabs', () => {
    expect(barView({ tabs: [], here: 'main', width: 400, notch: true })).toEqual({ pills: [] });
  });

  describe('with too little room', () => {
    const tabs = ['ABC-1', 'ABC-2', 'ABC-3', 'ABC-4', 'ABC-5', 'ABC-6'].map((ticket, index) =>
      view(ticket, index === 5 ? 'waiting' : 'done', { detail: '' }),
    );
    const width = 300;

    it('keeps what fits in order and counts the rest in "+N" with its most urgent state', () => {
      const { pills, more } = barView({ tabs, here: 'main', width, notch: false });
      expect(pills.length).toBeGreaterThan(0);
      expect(pills.length + (more?.count ?? 0)).toBe(6);
      expect(more?.status).toBe('waiting');
      expect(pills.map(pill => pill.ticket)).toEqual(tabs.slice(0, pills.length).map(tab => tab.task.ticket));
    });

    it('never hides the tab you are on', () => {
      const { pills } = barView({ tabs, here: 'ABC-6', width, notch: false });
      expect(pills.some(pill => pill.ticket === 'ABC-6' && pill.current)).toBe(true);
    });

    it('fits what it shows in the room it was given', () => {
      const { pills } = barView({ tabs, here: 'ABC-6', width, notch: false });
      const used = pills.reduce((sum, pill) => sum + pillWidth(pill) + 4, 0);
      expect(used).toBeLessThanOrEqual(width);
    });
  });

  describe('on a screen with a notch', () => {
    const tabs = [view('ABC-1', 'working'), view('ABC-2', 'waiting', { detail: 'Approve the plan' }), view('ABC-3', 'failed', { detail: 'Open failed' })];

    it('puts the first tab that needs you beside the clock, with its detail', () => {
      const { attention } = barView({ tabs, here: 'ABC-1', width: WIDE, notch: true });
      expect(attention).toEqual({ ticket: 'ABC-2', status: 'waiting', note: 'Approve the plan' });
    });

    it('keeps the notes off the tabs themselves', () => {
      const { pills } = barView({ tabs, here: 'ABC-1', width: WIDE, notch: true });
      expect(pills.every(pill => pill.note === undefined)).toBe(true);
    });

    it('skips the tab you are on', () => {
      const { attention } = barView({ tabs, here: 'ABC-2', width: WIDE, notch: true });
      expect(attention?.ticket).toBe('ABC-3');
    });

    it('shows nothing there when no tab needs you', () => {
      expect(barView({ tabs: [view('ABC-1', 'working')], here: 'main', width: WIDE, notch: true }).attention).toBeUndefined();
    });
  });
});

describe('mostUrgent', () => {
  it('ranks waiting, failed, working, done', () => {
    expect(mostUrgent(['done', 'failed', 'working'])).toBe('failed');
    expect(mostUrgent(['done', 'working'])).toBe('working');
    expect(mostUrgent([])).toBeUndefined();
  });
});

describe('clockText', () => {
  it('gives the day and a 24 hour time', () => {
    expect(clockText(new Date(2026, 11, 10, 14, 32), 'en-GB')).toEqual({ date: 'Thu 10 Dec', time: '14:32' });
    expect(clockText(new Date(2026, 11, 10, 9, 5), 'en-GB').time).toBe('09:05');
  });
});
