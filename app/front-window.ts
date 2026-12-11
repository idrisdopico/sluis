import { execFile } from 'node:child_process';

import type { Rectangle } from 'electron';

export type FrontWindow = Rectangle & { pid: number; fullScreen: boolean };

const TIMEOUT_MS = 3000;

// Through System Events: it needs Accessibility for Sluis, which macOS asks for once.
const READ = `function run() {
  const proc = Application('System Events').processes.whose({ frontmost: true })[0];
  const win = proc.windows[0];
  const [x, y] = win.position();
  const [width, height] = win.size();
  let fullScreen = false;
  try { fullScreen = win.attributes.byName('AXFullScreen').value() === true; } catch (e) {}
  return JSON.stringify({ pid: proc.unixId(), x, y, width, height, fullScreen });
}`;

const MOVE = `function run(argv) {
  const [pid, x, y, width, height] = argv.map(Number);
  const win = Application('System Events').processes.whose({ unixId: pid })[0].windows[0];
  win.position = [x, y];
  win.size = [width, height];
}`;

function osascript(script: string, args: readonly string[]): Promise<string | undefined> {
  return new Promise(resolve => {
    execFile('osascript', ['-l', 'JavaScript', '-e', script, ...args], { timeout: TIMEOUT_MS }, (error, stdout) =>
      resolve(error === null ? stdout : undefined),
    );
  });
}

function isFrontWindow(value: unknown): value is FrontWindow {
  if (typeof value !== 'object' || value === null) return false;
  const fields = ['pid', 'x', 'y', 'width', 'height'].map(name => Reflect.get(value, name));
  return fields.every(field => typeof field === 'number') && typeof Reflect.get(value, 'fullScreen') === 'boolean';
}

// Undefined when there is no front window or Sluis may not look.
export async function readFrontWindow(): Promise<FrontWindow | undefined> {
  const output = await osascript(READ, []);
  if (output === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(output);
    return isFrontWindow(value) ? value : undefined;
  } catch {
    return undefined;
  }
}

export async function moveFrontWindow(pid: number, frame: Rectangle): Promise<boolean> {
  const args = [pid, frame.x, frame.y, frame.width, frame.height].map(value => String(Math.round(value)));
  return (await osascript(MOVE, args)) !== undefined;
}
