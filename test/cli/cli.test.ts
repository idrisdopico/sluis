import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// The real command line and hook, each as a process of its own, with a scratch home folder
// and a stand-in for AeroSpace first on the PATH. Nothing here reads the developer's own state.
const REPO = path.resolve(import.meta.dirname, '..', '..');
const LOADER = path.join(REPO, 'node_modules', 'tsx', 'dist', 'loader.mjs');
const AEROSPACE = '#!/bin/sh\ncase "$*" in *--json*) echo "[]";; *--focused*) echo main;; esac\n';

let home: string;

beforeEach(() => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-cli-')));
  fs.mkdirSync(path.join(home, 'bin'));
  fs.writeFileSync(path.join(home, 'bin', 'aerospace'), AEROSPACE, { mode: 0o755 });
});

afterEach(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

function run(script: 'main' | 'hook', args: string[], input = '', env: Record<string, string> = {}) {
  const result = spawnSync(process.execPath, ['--import', LOADER, path.join(REPO, 'src', 'cli', `${script}.ts`), ...args], {
    cwd: home,
    input,
    encoding: 'utf8',
    env: { HOME: home, PATH: `${path.join(home, 'bin')}:/usr/bin:/bin`, ...env },
  });
  return { status: result.status, stdout: result.stdout.trim(), stderr: result.stderr.trim() };
}

const toolCall = (command: string) =>
  JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, cwd: home });

describe('the gate hook as a process', { timeout: 20000 }, () => {
  it('lets an ordinary command through, silently', () => {
    expect(run('hook', [], toolCall('ls'))).toEqual({ status: 0, stdout: '', stderr: '' });
  });

  it('blocks with exit 2 and the reason for the agent', () => {
    const result = run('hook', [], toolCall('gh pr merge 12'));

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('Merging a pull request is never allowed.');
  });

  it('says so when it could not read the tool call', () => {
    const result = run('hook', [], 'not json');

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('could not read the tool call');
  });
});

describe('the command line as a process', { timeout: 20000 }, () => {
  it('prints the usage and exits 2 for a command it does not know', () => {
    const result = run('main', ['nonsense']);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: sluis open <ticket>');
  });

  it('lists no tabs on a machine without any, as JSON', () => {
    expect(run('main', ['tabs', '--json'])).toEqual({ status: 0, stdout: '[]', stderr: '' });
  });

  it('stays silent and exits 0 in a hook, whatever it is fed', () => {
    expect(run('main', ['session-event', 'stopped'], 'garbage')).toEqual({ status: 0, stdout: '', stderr: '' });
    expect(run('main', ['session-context'])).toEqual({ status: 0, stdout: '', stderr: '' });
  });

  it('saves the agent\'s session id from a hook, so the tab can resume that conversation', () => {
    const state = path.join(home, '.sluis');
    const context = path.join(state, 'context', 'SESSION-1.md');
    fs.mkdirSync(path.dirname(context), { recursive: true });
    fs.writeFileSync(context, '- Tab: SESSION-1\n');
    const tab = { ticket: 'SESSION-1', title: 'Session', url: '', workspace: 'SESSION-1', dir: home, openedAt: '2026-12-16T10:00:00.000Z', free: true };
    fs.writeFileSync(path.join(state, 'tabs.json'), JSON.stringify([tab]));
    const resume = (name: string) => fs.readFileSync(path.join(state, 'sessions', name), 'utf8').trim();
    const env = { SLUIS_CONTEXT: context };

    expect(run('main', ['session-context'], JSON.stringify({ session_id: 'a1b2c3d4-0000-4000-8000-00000000000a' }), env).status).toBe(0);
    expect(resume('SESSION-1.resume')).toBe('a1b2c3d4-0000-4000-8000-00000000000a');

    run('main', ['session-event', 'working'], JSON.stringify({ session_id: 'a1b2c3d4-0000-4000-8000-00000000000b' }), { ...env, SLUIS_SESSION: '2' });
    expect(resume('SESSION-1.2.resume')).toBe('a1b2c3d4-0000-4000-8000-00000000000b');
  });

  it('records a /review-pr report from the end of a turn, with the commit it reviewed', () => {
    const state = path.join(home, '.sluis');
    const context = path.join(state, 'context', 'ABC-1.md');
    fs.mkdirSync(path.dirname(context), { recursive: true });
    fs.writeFileSync(context, '- Tab: ABC-1\n');
    const repo = path.join(home, 'repo');
    fs.mkdirSync(repo);
    const git = (...args: string[]) => spawnSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t.test', ...args], { encoding: 'utf8' }).stdout.trim();
    git('init', '--quiet');
    git('commit', '--quiet', '--allow-empty', '-m', 'one');
    const transcript = path.join(home, 'session.jsonl');
    const report = '## PR review: feat/ABC-1\n\n### 🔴 Blocking (1)\n### 🟡 Should fix (2)';
    fs.writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: report }] } })}\n`);

    const input = JSON.stringify({ cwd: repo, transcript_path: transcript });
    expect(run('main', ['session-event', 'stopped'], input, { SLUIS_CONTEXT: context }).status).toBe(0);

    const review: unknown = JSON.parse(fs.readFileSync(path.join(state, 'checks', 'ABC-1.review.json'), 'utf8'));
    expect(review).toMatchObject({ commit: git('rev-parse', 'HEAD'), blocking: 1, shouldFix: 2 });
  });

  it('names the config file when it cannot be read', () => {
    const file = path.join(home, '.config', 'sluis', 'config.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{');

    const result = run('main', ['tabs', '--json']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain(file);
  });
});
