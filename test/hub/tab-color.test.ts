import { describe, expect, it } from 'vitest';

import { TAB_COLORS, freeColor, withColors } from '../../src/domains/status';

const at = (minute: number) => `2026-12-16T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('freeColor', () => {
  it('takes the first colour no open tab has', () => {
    expect(freeColor([])).toBe(0);
    expect(freeColor([0, 1, 3])).toBe(2);
    expect(freeColor([undefined, 0])).toBe(1);
  });

  it('with every colour taken, takes the one fewest tabs have', () => {
    const all = Array.from({ length: TAB_COLORS }, (_, color) => color);
    expect(freeColor([...all, 0, 1])).toBe(2);
  });
});

describe('withColors', () => {
  it('keeps the colour a tab was opened with', () => {
    expect(withColors([{ openedAt: at(1), color: 5 }, { openedAt: at(2), color: 2 }]).map(tab => tab.color)).toEqual([5, 2]);
  });

  it('gives a tab without one the first free colour, in the order the tabs were opened', () => {
    const tabs = [
      { ticket: 'C', openedAt: at(3) },
      { ticket: 'A', openedAt: at(1) },
      { ticket: 'B', openedAt: at(2), color: 0 },
    ];
    expect(withColors(tabs).map(tab => [tab.ticket, tab.color])).toEqual([
      ['C', 2],
      ['A', 1],
      ['B', 0],
    ]);
  });

  it('keeps a saved colour when an earlier tab closes', () => {
    const before = withColors([{ ticket: 'A', openedAt: at(1), color: 0 }, { ticket: 'B', openedAt: at(2), color: 1 }]);
    const after = withColors([{ ticket: 'B', openedAt: at(2), color: 1 }]);
    expect(after[0]?.color).toBe(before[1]?.color);
  });
});
