import { describe, expect, it } from 'vitest';

import { emptyHistory, step, visit } from '../../app/history';
import type { History } from '../../app/history';

const all = () => true;
const visits = (...workspaces: string[]): History => workspaces.reduce(visit, emptyHistory);

describe('the history of workspaces', () => {
  it('goes back and forward through the workspaces you were on', () => {
    const history = visits('main', 'ABC-1', 'ABC-2');
    const back = step(history, -1, all);
    expect(back.to).toBe('ABC-1');
    const twice = step(back.history, -1, all);
    expect(twice.to).toBe('main');
    expect(step(twice.history, 1, all).to).toBe('ABC-1');
  });

  it('counts arriving where back went as no new visit', () => {
    const { history } = step(visits('main', 'ABC-1'), -1, all);
    const arrived = visit(history, 'main');
    expect(arrived).toEqual({ entries: ['main', 'ABC-1'], index: 0 });
    expect(step(arrived, 1, all).to).toBe('ABC-1');
  });

  it('keeps forward when a look from before the switch still reports where you were', () => {
    const { history } = step(visits('main', 'ABC-1'), -1, all, 1000);
    const stale = visit(history, 'ABC-1', 1200);
    const arrived = visit(stale, 'main', 1400);
    expect(step(arrived, 1, all, 2000).to).toBe('ABC-1');
  });

  it('counts visits again once the switch is over or never came', () => {
    const { history } = step(visits('main', 'ABC-1', 'ABC-2'), -1, all, 1000);
    expect(visit(visit(history, 'ABC-1', 1100), 'ABC-3', 1200).entries).toEqual(['main', 'ABC-1', 'ABC-3']);
    expect(visit(history, 'ABC-3', 5000).entries).toEqual(['main', 'ABC-1', 'ABC-3']);
  });

  it('drops what was ahead when you go somewhere new after going back', () => {
    const { history } = step(visits('main', 'ABC-1', 'ABC-2'), -1, all);
    const branched = visit(visit(history, 'ABC-1'), 'ABC-3');
    expect(branched.entries).toEqual(['main', 'ABC-1', 'ABC-3']);
    expect(step(branched, 1, all).to).toBeUndefined();
  });

  it('skips a workspace that is gone, and stays put with nothing that way', () => {
    const history = visits('main', 'ABC-1', 'ABC-2');
    expect(step(history, -1, workspace => workspace !== 'ABC-1').to).toBe('main');
    const none = step(history, 1, all);
    expect(none.to).toBeUndefined();
    expect(none.history).toBe(history);
  });

  it('skips the workspace you are on when it comes up again, and keeps fifty', () => {
    const history = visits('main', 'ABC-1', 'main', 'ABC-1');
    expect(step(history, -1, all).to).toBe('main');
    const long = visits(...Array.from({ length: 60 }, (_, index) => `W-${index}`));
    expect(long.entries).toHaveLength(50);
    expect(long.entries[0]).toBe('W-10');
  });
});
