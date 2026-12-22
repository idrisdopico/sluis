import { describe, expect, it } from 'vitest';

import { emptyHistory, step, visit } from '../../app/history';
import { latest } from '../../app/latest';

describe('answers from before a change', () => {
  it('drops a look asked before the switch, so going back keeps forward', () => {
    const focus = latest();
    let history = ['main', 'ABC-1'].reduce((sofar, workspace) => visit(sofar, workspace), emptyHistory);
    const asked = focus.ask();

    focus.changed();
    history = step(history, -1, () => true).history;
    if (focus.isCurrent(asked)) history = visit(history, 'ABC-1');

    expect(step(history, 1, () => true).to).toBe('ABC-1');
  });

  it('takes a look asked after the switch', () => {
    const focus = latest();
    focus.changed();
    expect(focus.isCurrent(focus.ask())).toBe(true);
  });
});
