import { execFile } from 'node:child_process';

export type AerospaceRun = (args: readonly string[]) => Promise<string | undefined>;

const TIMEOUT_MS = 2000;

// Never execFileSync from the app: AeroSpace asks the app about its windows while it runs a
// command, and a main thread that waits on AeroSpace cannot answer. Both then wait until
// AeroSpace gives up, about 1.5 s on every workspace switch (decision 2026-12-10).
export function aerospaceRun(env: NodeJS.ProcessEnv): AerospaceRun {
  return args =>
    new Promise(resolve => {
      execFile('aerospace', [...args], { env, timeout: TIMEOUT_MS }, (error, stdout) => resolve(error === null ? stdout : undefined));
    });
}

// One command at a time, in the order asked: overlapping focus commands crashed AeroSpace.
// A failed command does not stop the ones after it.
export function oneAtATime(run: AerospaceRun): AerospaceRun {
  let tail: Promise<unknown> = Promise.resolve();
  return args => {
    const next = tail.then(() => run(args));
    tail = next.catch(() => undefined);
    return next;
  };
}
