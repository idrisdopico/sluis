import { describe, expect, it } from 'vitest';

import { oneAtATime } from '../../app/aerospace-calls';

type Pending = { args: readonly string[]; finish: (output: string | undefined) => void; fail: () => void };

function fakeRun(): { run: (args: readonly string[]) => Promise<string | undefined>; pending: Pending[]; started: string[] } {
  const pending: Pending[] = [];
  const started: string[] = [];
  return {
    pending,
    started,
    run: args =>
      new Promise((resolve, reject) => {
        started.push(args.join(' '));
        pending.push({ args, finish: resolve, fail: () => reject(new Error('aerospace failed')) });
      }),
  };
}

const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 0));

describe('oneAtATime', () => {
  it('starts a command only after the one before it has finished', async () => {
    const fake = fakeRun();
    const run = oneAtATime(fake.run);
    const first = run(['list-workspaces', '--focused']);
    const second = run(['move-node-to-workspace', '--window-id', '1', 'main']);
    await settle();
    expect(fake.started).toEqual(['list-workspaces --focused']);
    fake.pending[0]?.finish('main\n');
    await expect(first).resolves.toBe('main\n');
    await settle();
    expect(fake.started).toEqual(['list-workspaces --focused', 'move-node-to-workspace --window-id 1 main']);
    fake.pending[1]?.finish('');
    await expect(second).resolves.toBe('');
  });

  it('goes on after a command that failed', async () => {
    const fake = fakeRun();
    const run = oneAtATime(fake.run);
    const first = run(['a']);
    const second = run(['b']);
    await settle();
    fake.pending[0]?.fail();
    await expect(first).rejects.toThrow('aerospace failed');
    await settle();
    expect(fake.started).toEqual(['a', 'b']);
    fake.pending[1]?.finish('ok');
    await expect(second).resolves.toBe('ok');
  });
});

describe('the app', () => {
  it('never waits on another program from its main thread with execFileSync, except the login shell at start', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const dir = path.join(import.meta.dirname, '..', '..', 'app');
    const calls = fs
      .readdirSync(dir)
      .filter(file => file.endsWith('.ts'))
      .flatMap(file =>
        fs
          .readFileSync(path.join(dir, file), 'utf8')
          .split('\n')
          .filter(line => /execFileSync\(/.test(line))
          .map(line => `${file}: ${line.trim()}`),
      );
    expect(calls).toEqual(['main.ts: const output = execFileSync(']);
  });
});
