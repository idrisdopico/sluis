import fs from 'node:fs';
import path from 'node:path';

import { BrowserWindow, screen } from 'electron';

import type { OpenStep } from '../src/domains/workspace';

import type { OpenProgress } from './bridge';

const SESSION_TIMEOUT_MS = 45000;
const SESSION_POLL_MS = 250;
const HOLD_MS = 900;
const FAILED_HOLD_MS = 2500;
const TICKET_FILE = /^([A-Z][A-Z0-9]+-\d+)\.jsonl$/;

type Event = { type?: unknown; run?: unknown; message?: unknown } & Partial<OpenStep>;

type Run = {
  id: string;
  seen: number;
  startedAt: number;
  overlay?: BrowserWindow;
  loaded: Promise<void>;
  waitFor?: string;
  sessionLabel: string;
  held: Event[];
};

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

function readEvents(file: string): Event[] {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .flatMap(line => {
      try {
        const value: unknown = JSON.parse(line);
        return typeof value === 'object' && value !== null ? [value as Event] : [];
      } catch {
        return [];
      }
    });
}

function runId(events: readonly Event[]): string | undefined {
  const first = events[0];
  return first?.type === 'begin' && typeof first.run === 'string' ? first.run : undefined;
}

// Shows the loading screen for every `sluis open` that writes a progress file, whoever ran it.
export function watchOpens(dir: string, onShown: () => void): { dismiss: (ticket: string) => void } {
  fs.mkdirSync(dir, { recursive: true });
  const runs = new Map<string, Run>();

  const close = (ticket: string, run: Run, delay: number): void => {
    setTimeout(() => {
      if (run.overlay !== undefined && !run.overlay.isDestroyed()) run.overlay.destroy();
      if (runs.get(ticket) === run) run.overlay = undefined;
    }, delay);
  };

  const send = (run: Run, event: OpenProgress): void => {
    const target = run.overlay;
    if (target === undefined) return;
    void run.loaded.then(() => {
      if (!target.isDestroyed()) target.webContents.send('open-progress', event);
    });
  };

  const handle = (ticket: string, run: Run, event: Event): void => {
    // Until the tracker has found the ticket, the panel shows the lookup; a ticket that is
    // not found never covers the screen.
    if (event.type === 'step' && run.overlay === undefined && !(event.id === 'ticket' && event.state === 'done')) {
      run.held.push(event);
      return;
    }
    if (event.type === 'step' && event.id !== undefined && event.label !== undefined) {
      if (run.overlay === undefined) {
        const created = createOverlay();
        run.overlay = created;
        run.loaded = created.loadFile(path.join(__dirname, 'renderer', 'overlay.html')).then(() => {
          created.showInactive();
          onShown();
        });
        send(run, { type: 'start', ticket });
        for (const held of run.held) {
          if (held.id !== undefined && held.label !== undefined) {
            send(run, { type: 'step', step: { id: held.id, label: held.label, state: held.state ?? 'pending' } });
          }
        }
        run.held = [];
      }
      if (event.id === 'session' && event.waitFor !== undefined) {
        run.waitFor = event.waitFor;
        run.sessionLabel = event.label;
      }
      send(run, { type: 'step', step: { id: event.id, label: event.label, state: event.state ?? 'pending' } });
    } else if (event.type === 'failed' && run.overlay !== undefined) {
      send(run, { type: 'failed', message: typeof event.message === 'string' ? event.message : 'Could not open it.' });
      close(ticket, run, FAILED_HOLD_MS);
    } else if (event.type === 'done' && run.overlay !== undefined) {
      const waiting = run.waitFor !== undefined ? sessionStarted(run.waitFor, run.startedAt) : Promise.resolve(true);
      void waiting.then(started => {
        if (run.waitFor !== undefined) {
          send(run, {
            type: 'step',
            step: started
              ? { id: 'session', label: run.sessionLabel.replace(/^Handing the context to/, 'Context handed to'), state: 'done' }
              : { id: 'session', label: 'Still starting: check the terminal', state: 'skipped' },
          });
        }
        send(run, { type: 'finish' });
        close(ticket, run, HOLD_MS);
      });
    }
  };

  const update = (name: string): void => {
    const ticket = TICKET_FILE.exec(name)?.[1];
    if (ticket === undefined) return;
    const events = readEvents(path.join(dir, name));
    const id = runId(events);
    if (id === undefined) return;
    let run = runs.get(ticket);
    if (run?.id !== id) {
      run = { id, seen: 0, startedAt: Date.now() - 1000, loaded: Promise.resolve(), sessionLabel: '', held: [] };
      runs.set(ticket, run);
    }
    for (const event of events.slice(run.seen)) handle(ticket, run, event);
    run.seen = events.length;
  };

  for (const name of fs.readdirSync(dir)) {
    const ticket = TICKET_FILE.exec(name)?.[1];
    const id = runId(readEvents(path.join(dir, name)));
    if (ticket !== undefined && id !== undefined) {
      runs.set(ticket, { id, seen: Number.MAX_SAFE_INTEGER, startedAt: 0, loaded: Promise.resolve(), sessionLabel: '', held: [] });
    }
  }
  fs.watch(dir, (_kind, name) => {
    if (typeof name === 'string') update(name);
  });

  return {
    dismiss: ticket => {
      const run = runs.get(ticket);
      if (run !== undefined) close(ticket, run, 0);
    },
  };
}
