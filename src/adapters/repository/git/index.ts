import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

import type { Repository } from '../../../ports/repository';

const TIMEOUT_MS = 30000;

function git(dir: string, args: string[]): string {
  try {
    return execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: TIMEOUT_MS,
    }).trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ETIMEDOUT') throw error;
    throw new Error(`git ${args[0] ?? ''} did not finish within ${TIMEOUT_MS / 1000} seconds in ${dir}.`);
  }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

export function createGitRepository(): Repository {
  return {
    currentBranch: dir => {
      try {
        const branch = git(dir, ['rev-parse', '--abbrev-ref', 'HEAD']);
        return branch === '' || branch === 'HEAD' ? undefined : branch;
      } catch {
        return undefined;
      }
    },
    headCommit: dir => {
      try {
        const commit = git(dir, ['rev-parse', 'HEAD']);
        return /^[0-9a-f]{40}$/.test(commit) ? commit : undefined;
      } catch {
        return undefined;
      }
    },
    topLevel: dir => {
      try {
        const top = git(dir, ['rev-parse', '--show-toplevel']);
        return top === '' ? undefined : fs.realpathSync(top);
      } catch {
        return undefined;
      }
    },
    gitAlias: (dir, name) => {
      try {
        const alias = git(dir, ['config', '--get', `alias.${name}`]);
        return alias === '' ? undefined : alias;
      } catch {
        return undefined;
      }
    },
    freshDetachedWorktree: (checkout, dir) => {
      let base = 'origin/main';
      try {
        base = git(checkout, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']) || base;
      } catch {
        // No remote HEAD recorded: main is the usual default.
      }
      git(checkout, ['fetch', '--quiet', 'origin', base.replace(/^origin\//, '')]);
      if (!fs.existsSync(dir)) {
        git(checkout, ['worktree', 'add', '--quiet', '--detach', dir, base]);
        return;
      }
      if (git(dir, ['status', '--porcelain']) === '') git(dir, ['checkout', '--quiet', '--detach', base]);
    },
    pendingWork: dir => {
      if (!fs.existsSync(dir)) return [];
      try {
        const changes = git(dir, ['status', '--porcelain']).split('\n').filter(line => line !== '');
        const unpushed = Number(git(dir, ['rev-list', '--count', 'HEAD', '--not', '--remotes']));
        return [
          ...(changes.length > 0 ? [`${plural(changes.length, 'uncommitted change')} in ${dir}`] : []),
          ...(unpushed > 0 ? [`${plural(unpushed, 'commit')} not pushed in ${dir}`] : []),
        ];
      } catch {
        return [`Could not check ${dir} for unpushed work`];
      }
    },
  };
}
