import { describe, expect, it } from 'vitest';

import { parseBattery } from '../../app/battery';

describe('parseBattery', () => {
  it('reads the level and the charger from a laptop', () => {
    expect(parseBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=24051811)\t100%; charged; 0:00 remaining present: true\n")).toEqual({ percent: 100, charging: true });
    expect(parseBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t82%; discharging; 5:12 remaining present: true\n")).toEqual({ percent: 82, charging: false });
  });

  it('shows no battery on a Mac without one, or for output it cannot read', () => {
    expect(parseBattery("Now drawing from 'AC Power'\n")).toBeUndefined();
    expect(parseBattery('')).toBeUndefined();
    expect(parseBattery(' -InternalBattery-0 (id=1)\t140%; charging; present: true')).toBeUndefined();
  });
});
