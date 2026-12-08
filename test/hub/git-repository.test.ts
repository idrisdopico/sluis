import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createGitRepository } from '../../src/adapters/repository/git';

let dir: string;

function git(...args: string[]): void {
  execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
    stdio: 'ignore',
  });
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-git-'));
  git('init', '--quiet');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('pendingWork', () => {
  it('reports uncommitted changes and commits that are on no remote', () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
    git('add', 'a.txt');
    git('commit', '--quiet', '-m', 'first');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b');

    expect(createGitRepository().pendingWork(dir)).toEqual([
      `1 uncommitted change in ${dir}`,
      `1 commit not pushed in ${dir}`,
    ]);
  });

  it('reports nothing for a folder that no longer exists', () => {
    expect(createGitRepository().pendingWork(path.join(dir, 'gone'))).toEqual([]);
  });

  it('warns instead of staying silent when the folder is not a repository', () => {
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-plain-'));

    expect(createGitRepository().pendingWork(plain)).toEqual([
      `Could not check ${plain} for unpushed work`,
    ]);
    fs.rmSync(plain, { recursive: true, force: true });
  });
});
