import { describe, expect, it } from 'vitest';

import { nextAsk } from '../../app/ask-view';

const request = (id: string) => ({ id, gate: 'handoff', subject: 'ABC-1', action: 'x', pid: 1 });

describe('ask window', () => {
  it('shows the request that has waited longest', () => {
    const pending = [request('1796906300000-2'), request('1796906100000-3'), request('1796906200000-1')];

    expect(nextAsk(pending)?.id).toBe('1796906100000-3');
    expect(nextAsk([])).toBeUndefined();
  });
});
