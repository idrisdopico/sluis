// Checks the top bar of the running Sluis app against the real AeroSpace: `pnpm bar:check`.
// It switches workspaces for about 20 seconds, so it is not part of `pnpm check`.
import { execFileSync } from 'node:child_process';

const SWITCH_LIMIT_MS = 200;
const FOLLOW_LIMIT_MS = 1500;
const RETURN_LIMIT_MS = 4000;
const SCRATCH = 'sluis-check';

type Listed = { id: string; workspace: string };

const aerospace = (...args: string[]): string => execFileSync('aerospace', args, { encoding: 'utf8', timeout: 5000 }).trim();

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

function bar(): Listed | undefined {
  const line = aerospace('list-windows', '--all', '--format', '%{window-id}|%{app-name}|%{window-title}|%{workspace}')
    .split('\n')
    .map(row => row.split('|'))
    .find(([, app, title]) => app === 'Sluis' && title === 'Sluis bar');
  return line === undefined ? undefined : { id: line[0] ?? '', workspace: line[3] ?? '' };
}

const focused = (): string => aerospace('list-workspaces', '--focused');

function waitFor(done: () => boolean, limit: number): number | undefined {
  const start = Date.now();
  while (Date.now() - start < limit) {
    if (done()) return Date.now() - start;
    sleep(50);
  }
  return undefined;
}

// A bar AeroSpace does not manage shows on every workspace; a managed one must be moved along.
const barIsHere = (): boolean => {
  const listed = bar();
  return listed === undefined || listed.workspace === focused();
};

const results: { name: string; ok: boolean; detail: string }[] = [];
const record = (name: string, ok: boolean, detail: string): void => {
  results.push({ name, ok, detail });
};

function appRuns(): boolean {
  try {
    execFileSync('pgrep', ['-f', '/Sluis.app/Contents/MacOS/Sluis$'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function run(): void {
  if (!appRuns()) {
    record('the app runs', false, 'Sluis is not running: start it, click the bar once, and run this again');
    return;
  }
  const home = focused();
  const other = home === SCRATCH ? 'main' : SCRATCH;

  const times: number[] = [];
  for (let round = 0; round < 5; round += 1) {
    for (const workspace of [other, home]) {
      const start = Date.now();
      aerospace('workspace', workspace);
      times.push(Date.now() - start);
    }
  }
  const slowest = Math.max(...times);
  record('ten switches in a row', slowest <= SWITCH_LIMIT_MS, `slowest ${slowest} ms, limit ${SWITCH_LIMIT_MS} ms`);

  const settled = waitFor(barIsHere, FOLLOW_LIMIT_MS);
  record('the bar is in place after them', settled !== undefined, settled === undefined ? `not on ${home} within ${FOLLOW_LIMIT_MS} ms` : `after ${settled} ms`);

  for (const workspace of [other, home]) {
    aerospace('workspace', workspace);
    const followed = waitFor(barIsHere, FOLLOW_LIMIT_MS);
    record(`the bar follows to ${workspace === home ? 'the workspace you started on' : 'another workspace'}`, followed !== undefined, followed === undefined ? `not there within ${FOLLOW_LIMIT_MS} ms` : `after ${followed} ms`);
  }

  const before = bar();
  if (before === undefined) {
    record('the bar comes back when its window is closed', true, 'skipped: AeroSpace does not manage the bar yet (click it once)');
  } else {
    aerospace('close', '--window-id', before.id);
    const back = waitFor(() => {
      const now = bar();
      return now !== undefined && now.id !== before.id;
    }, RETURN_LIMIT_MS);
    record('the bar comes back when its window is closed', back !== undefined, back === undefined ? `no new bar within ${RETURN_LIMIT_MS} ms` : `after ${back} ms`);
  }

  record('the app still runs', appRuns(), appRuns() ? 'yes' : 'the app is gone');
  if (focused() !== home) aerospace('workspace', home);
}

run();
for (const { name, ok, detail } of results) process.stdout.write(`${ok ? 'ok' : 'FAILED'} bar check, ${name}: ${detail}\n`);
process.exit(results.every(result => result.ok) ? 0 : 1);
