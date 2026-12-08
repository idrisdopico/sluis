import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { BrowserWindow, screen } from 'electron';

import type { OpenStep } from '../src/domains/workspace';

import type { CliResult, OpenProgress } from './bridge';

const SESSION_TIMEOUT_MS = 45000;
const SESSION_POLL_MS = 250;
const HOLD_MS = 900;

type Cli = { command: string; args: string[]; env: NodeJS.ProcessEnv };

function createOverlay(): BrowserWindow {
  const { bounds } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const window = new BrowserWindow({
    ...bounds,
    show: false,
    frame: false,
    type: 'panel',
    focusable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    resizable: false,
    movable: false,
    enableLargerThanScreen: true,
    vibrancy: 'fullscreen-ui',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  // Above the windows that open behind it, and never taking their focus or clicks.
  window.setAlwaysOnTop(true, 'screen-saver');
  window.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  window.setIgnoreMouseEvents(true);
  return window;
}

function sessionStarted(file: string, since: number): Promise<boolean> {
  const deadline = Date.now() + SESSION_TIMEOUT_MS;
  return new Promise(resolve => {
    const check = (): void => {
      const started = fs.existsSync(file) && fs.statSync(file).mtimeMs >= since;
      if (started || Date.now() > deadline) resolve(started);
      else setTimeout(check, SESSION_POLL_MS);
    };
    check();
  });
}

function parse(line: string): { type?: unknown; message?: unknown } & Partial<OpenStep> {
  try {
    const value: unknown = JSON.parse(line);
    return typeof value === 'object' && value !== null ? value : {};
  } catch {
    return {};
  }
}

export function openWithOverlay(
  ticket: string,
  cli: Cli,
  onShown: () => void,
): Promise<CliResult & { overlayShown: boolean }> {
  const startedAt = Date.now() - 1000;
  let overlay: BrowserWindow | undefined;
  let loaded: Promise<void> = Promise.resolve();
  let waitFor: string | undefined;
  let sessionLabel = '';
  let doneMessage = '';
  let stderr = '';
  let pending = '';

  const send = (event: OpenProgress): void => {
    const target = overlay;
    if (target === undefined) return;
    void loaded.then(() => {
      if (!target.isDestroyed()) target.webContents.send('open-progress', event);
    });
  };

  const handle = (line: string): void => {
    const message = parse(line);
    if (message.type === 'done' && typeof message.message === 'string') doneMessage = message.message;
    if (message.type !== 'step' || message.id === undefined || message.label === undefined) return;
    if (overlay === undefined) {
      const created = createOverlay();
      overlay = created;
      loaded = created.loadFile(path.join(__dirname, 'renderer', 'overlay.html')).then(() => {
        created.showInactive();
        onShown();
      });
      send({ type: 'start', ticket });
    }
    const step: OpenStep = { id: message.id, label: message.label, state: message.state ?? 'pending' };
    if (step.id === 'session' && message.waitFor !== undefined) {
      waitFor = message.waitFor;
      sessionLabel = step.label;
    }
    send({ type: 'step', step });
  };

  return new Promise(resolve => {
    const child = spawn(cli.command, cli.args, { env: cli.env });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      pending += chunk;
      let end = pending.indexOf('\n');
      while (end >= 0) {
        handle(pending.slice(0, end));
        pending = pending.slice(end + 1);
        end = pending.indexOf('\n');
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('close', code => {
      const ok = code === 0;
      const message = ok ? doneMessage : stderr.trim().replace(/^sluis: /, '');
      const shown = overlay;
      if (shown === undefined) {
        resolve({ ok, message, overlayShown: false });
        return;
      }
      if (!ok) {
        void loaded.then(() => shown.destroy());
        resolve({ ok, message, overlayShown: true });
        return;
      }
      resolve({ ok, message, overlayShown: true });
      const waiting = waitFor !== undefined ? sessionStarted(waitFor, startedAt) : Promise.resolve(true);
      void waiting.then(started => {
        if (waitFor !== undefined) {
          send({
            type: 'step',
            step: started
              ? { id: 'session', label: sessionLabel.replace(/^Handing the context to/, 'Context handed to'), state: 'done' }
              : { id: 'session', label: 'Still starting: check the terminal', state: 'skipped' },
          });
        }
        send({ type: 'finish' });
        setTimeout(() => {
          if (!shown.isDestroyed()) shown.destroy();
        }, HOLD_MS);
      });
    });
  });
}
