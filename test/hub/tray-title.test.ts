import { describe, expect, it } from 'vitest';

import { newlyNeedingYou, trayTitle } from '../../app/tray-title';
import type { TabStatus, TabView } from '../../src/domains/status';
import { taskFrom } from '../../src/domains/task';

const view = (ticket: string, status: TabStatus, detail = ''): TabView => ({
  task: taskFrom({ ticket, progress: 'building', planApproved: true }),
  title: ticket,
  workspace: ticket,
  windows: [],
  current: false,
  status,
  detail,
});

describe('trayTitle', () => {
  it('names the ticket of the workspace you are on', () => {
    expect(trayTitle([view('ABC-1', 'working')], 'ABC-1')).toBe(' ABC-1');
  });

  it('names a workspace that is not a tab by its own name', () => {
    expect(trayTitle([view('ABC-1', 'working')], 'main')).toBe(' main');
  });

  it('adds how many tabs need you', () => {
    expect(trayTitle([view('ABC-1', 'waiting'), view('ABC-2', 'failed')], 'main')).toBe(' main · 2 need you');
    expect(trayTitle([view('ABC-1', 'waiting')], 'ABC-1')).toBe(' ABC-1 · 1 needs you');
  });

  it('shows nothing when AeroSpace does not answer and nothing needs you', () => {
    expect(trayTitle([], undefined)).toBe('');
  });
});

describe('newlyNeedingYou', () => {
  const stopped = view('ABC-1', 'waiting', 'Claude stopped');

  it('announces a tab that just started needing you', () => {
    expect(newlyNeedingYou([view('ABC-1', 'working')], [stopped], 'main')).toEqual([stopped]);
  });

  it('announces it once, not on every refresh', () => {
    expect(newlyNeedingYou([stopped], [stopped], 'main')).toEqual([]);
  });

  it('announces it again when it needs you for something new', () => {
    const asked = view('ABC-1', 'waiting', 'Claude needs your permission to use Bash');
    expect(newlyNeedingYou([stopped], [asked], 'main')).toEqual([asked]);
  });

  it('stays quiet about the tab you are on, and on the first look', () => {
    expect(newlyNeedingYou([view('ABC-1', 'working')], [stopped], 'ABC-1')).toEqual([]);
    expect(newlyNeedingYou(undefined, [stopped], 'main')).toEqual([]);
  });
});
