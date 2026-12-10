import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { loadBarShown, saveBarShown } from '../../app/bar-setting';

const dirs: string[] = [];
const file = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-bar-'));
  dirs.push(dir);
  return path.join(dir, 'bar.json');
};

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('the bar setting', () => {
  it('is shown until it is switched off, and remembers both', () => {
    const target = file();
    expect(loadBarShown(target)).toBe(true);
    saveBarShown(target, false);
    expect(loadBarShown(target)).toBe(false);
    saveBarShown(target, true);
    expect(loadBarShown(target)).toBe(true);
    expect(fs.readdirSync(path.dirname(target))).toEqual(['bar.json']);
  });

  it('reads an empty, half-written or wrong-shaped file as shown', () => {
    for (const content of ['', '{', '[false]', '{"shown":"no"}']) {
      const target = file();
      fs.writeFileSync(target, content);
      expect(loadBarShown(target)).toBe(true);
    }
  });
});
