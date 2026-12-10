import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadMoved, saveMoved } from '../../app/moved-store';

let dir: string;
const file = () => path.join(dir, 'moved.json');

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-moved-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('remembering moved tickets across a restart of the app', () => {
  it('gives back what was saved', () => {
    saveMoved(file(), new Map([['ABC-1', false], ['ABC-2', true]]));

    expect([...loadMoved(file())]).toEqual([['ABC-1', false], ['ABC-2', true]]);
  });

  it('starts empty without a file, and leaves no file behind for an empty list', () => {
    expect(loadMoved(file()).size).toBe(0);

    saveMoved(file(), new Map([['ABC-1', false]]));
    saveMoved(file(), new Map());

    expect(fs.existsSync(file())).toBe(false);
  });

  it.each(['', '{', '[]', '"x"', '{"ABC-1":"yes"}', '{"../x":true}'])('reads a broken or foreign file as nothing: %s', content => {
    fs.writeFileSync(file(), content);

    expect(loadMoved(file()).size).toBe(0);
  });
});
