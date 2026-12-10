import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createGitRepository } from '../../src/adapters/repository/git';

// Run inside a git hook (the pre-commit check), GIT_DIR and friends would point every git
// call here at this repo instead of the test's own.
for (const key of Object.keys(process.env)) if (key.startsWith('GIT_')) Reflect.deleteProperty(process.env, key);

let root: string;
const git = (dir: string, ...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

function commit(dir: string, file: string): string {
  fs.writeFileSync(path.join(dir, file), file);
  git(dir, 'add', file);
  git(dir, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', file);
  return git(dir, 'rev-parse', 'HEAD');
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-git-'));
  const origin = path.join(root, 'origin');
  fs.mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  commit(origin, 'a.txt');
  execFileSync('git', ['clone', '-q', origin, path.join(root, 'checkout')]);
  git(path.join(root, 'checkout'), 'checkout', '-qb', 'feat/ABC-1-thing');
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('freshDetachedWorktree', () => {
  it('makes a worktree on the latest default branch with no branch, and keeps it up to date', () => {
    const checkout = path.join(root, 'checkout');
    const dir = path.join(checkout, '.claude', 'worktrees', 'sluis-ideas');
    const repository = createGitRepository();

    repository.freshDetachedWorktree(checkout, dir);
    expect(repository.currentBranch(dir)).toBeUndefined();

    const latest = commit(path.join(root, 'origin'), 'b.txt');
    repository.freshDetachedWorktree(checkout, dir);
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(latest);
    expect(repository.currentBranch(checkout)).toBe('feat/ABC-1-thing');
  });

  it('leaves a worktree with changes where it is', () => {
    const checkout = path.join(root, 'checkout');
    const dir = path.join(checkout, '.claude', 'worktrees', 'sluis-ideas');
    const repository = createGitRepository();
    repository.freshDetachedWorktree(checkout, dir);
    const before = git(dir, 'rev-parse', 'HEAD');
    fs.writeFileSync(path.join(dir, 'a.txt'), 'changed');

    commit(path.join(root, 'origin'), 'b.txt');
    repository.freshDetachedWorktree(checkout, dir);
    expect(git(dir, 'rev-parse', 'HEAD')).toBe(before);
  });
});
