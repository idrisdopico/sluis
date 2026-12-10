import { describe, expect, it } from 'vitest';

import { ARM_MS, isArmed, nextAsk } from '../../app/ask-view';

const request = (id: string) => ({ id, gate: 'handoff', subject: 'ABC-1', action: 'x', pid: 1 });

describe('ask window', () => {
  it('shows the request that has waited longest', () => {
    const pending = [request('1796906300000-2'), request('1796906100000-3'), request('1796906200000-1')];

    expect(nextAsk(pending)?.id).toBe('1796906100000-3');
    expect(nextAsk([])).toBeUndefined();
  });
});

describe('answering the Move window', () => {
  it('ignores an answer that comes before you could have read the question', () => {
    expect(isArmed(1000, 1000)).toBe(false);
    expect(isArmed(1000, 1000 + ARM_MS - 1)).toBe(false);
  });

  it('takes an answer after that', () => {
    expect(isArmed(1000, 1000 + ARM_MS)).toBe(true);
  });
});
