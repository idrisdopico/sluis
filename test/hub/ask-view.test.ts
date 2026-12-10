import { describe, expect, it } from 'vitest';

import { nextAsk, timeLeft } from '../../app/ask-view';

const at = (iso: string) => new Date(iso).getTime();
const request = (id: string, expiresAt: string) => ({ id, gate: 'handoff', subject: 'ABC-1', action: 'x', expiresAt });

describe('ask window', () => {
  it('counts down in minutes and seconds, never below zero', () => {
    expect(timeLeft('2026-12-10T12:05:00Z', at('2026-12-10T12:00:08Z'))).toBe('4:52');
    expect(timeLeft('2026-12-10T12:05:00Z', at('2026-12-10T12:06:00Z'))).toBe('0:00');
  });

  it('shows the request that has waited longest, and none that ran out', () => {
    const now = at('2026-12-10T12:00:00Z');
    const pending = [request('late', '2026-12-10T12:04:00Z'), request('gone', '2026-12-10T11:59:00Z'), request('first', '2026-12-10T12:02:00Z')];

    expect(nextAsk(pending, now)?.id).toBe('first');
    expect(nextAsk([request('gone', '2026-12-10T11:59:00Z')], now)).toBeUndefined();
  });
});
