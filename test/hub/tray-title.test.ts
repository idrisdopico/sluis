import { describe, expect, it } from 'vitest';

import { trayTitle } from '../../app/tray-title';
import type { TabStatus, TabView } from '../../src/domains/status';
import { taskFrom } from '../../src/domains/task';

const view = (ticket: string, status: TabStatus): TabView => ({
  task: taskFrom({ ticket, progress: 'building', planApproved: true }),
  title: ticket,
  workspace: ticket,
  windows: [],
  current: false,
  status,
  detail: '',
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
