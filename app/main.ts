import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BrowserWindow, Menu, Notification, Tray, app, dialog, globalShortcut, ipcMain, nativeImage, screen } from 'electron';
import type { Rectangle } from 'electron';

import { loadHubConfig } from '../src/cli/config';
import type { TabView } from '../src/domains/status';
import { MAIN_WORKSPACE } from '../src/domains/workspace/open-plan';

import { aerospaceRun, oneAtATime } from './aerospace-calls';
import type { AerospaceRun } from './aerospace-calls';
import { watchAsks } from './ask-window';
import { parseBattery } from './battery';
import type { Battery } from './battery';
import { loadBarShown, saveBarShown } from './bar-setting';
import { barWindowOptions, dockBounds } from './bar-window';
import { boardColumns, parseBoardWindows } from './board-model';
import { tabsToClose } from './close-after-move';
import type { Moved } from './close-after-move';
import { live } from './live-window';
import { loadMoved, saveMoved } from './moved-store';
import type { BoardUpdate, CliResult, MenuItem } from './bridge';
import { watchOpens } from './overlay';
import { moveToFocusedArgs } from './panel-workspace';
import { cliResult } from './cli-result';
import { emptyHistory, step, visit } from './history';
import { latest } from './latest';
import { smokeApp } from './smoke';
import { TRAY_GUID } from './tray-options';
import { needsYou, newlyNeedingYou, trayTitle } from './tray-title';
import { VISIBLE_ARGS, focusedOf, parseVisible, shownOn } from './visible-workspaces';

const SHORTCUT = 'Control+Command+Space';
const SHORTCUT_LABEL = '⌃⌘Space';
// Back and forward between workspaces, as ⌘[ and ⌘] do in a browser.
const BACK = 'Control+Command+[';
const FORWARD = 'Control+Command+]';
const OWN_APP = 'Sluis';
const WORKSPACE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const REFRESH_MS = 3000;
const PANEL_WIDTH = 1180;
const PANEL_HEIGHT = 640;
const FOCUS_MS = 500;
const BATTERY_MS = 60000;
// GitHub and the tracker are asked about every ticket's PR once a minute, not on every refresh.
const CHECKS_MS = 60000;
// Long enough for a /e2e or /alpha command's workflow to set its pending status.
const AFTER_COMMAND_MS = 15000;
const TICKET = /^[A-Za-z][A-Za-z0-9]+-\d+$/;
const FALLBACK_PATH = '/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin';

// An app started from the Dock or Finder gets a bare PATH; the CLI needs the user's own
// (git, python3, aerospace), so it is read once from a login shell.
function loginPath(): string {
  try {
    const output = execFileSync(
      process.env.SHELL ?? '/bin/zsh',
      ['-ilc', 'printf "\\n__SLUIS_PATH__%s" "$PATH"'],
      { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const found = output.split('__SLUIS_PATH__')[1]?.trim();
    return found !== undefined && found !== '' ? found : FALLBACK_PATH;
  } catch {
    return FALLBACK_PATH;
  }
}

const cliEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1', PATH: loginPath() };
const runAerospace = oneAtATime(aerospaceRun(cliEnv));
// A smoke run only looks: AeroSpace focuses a window it moves, which would take your keyboard.
const aerospace: AerospaceRun = args => (smoke && !args[0]?.startsWith('list-') ? Promise.resolve(undefined) : runAerospace(args));

function cliScript(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'main.mjs')
    : path.join(app.getAppPath(), 'dist', 'main.mjs');
}

function runCli(args: string[]): Promise<CliResult & { stdout: string }> {
  return new Promise(resolve => {
    execFile(
      process.execPath,
      [cliScript(), ...args],
      { env: cliEnv, timeout: 60000 },
      (error, stdout, stderr) => resolve(cliResult(error, stdout, stderr)),
    );
  });
}

// Read on every show, so a changed config needs no restart.
function ticketPrefix(): string {
  try {
    return loadHubConfig().ticketPrefix ?? '';
  } catch {
    return '';
  }
}

function titleOf(ticket: string): string {
  return lastTabs?.find(tab => tab.task.ticket === ticket)?.title ?? '';
}

function handoffState(): string {
  try {
    return loadHubConfig().flow.handoffState;
  } catch {
    return 'In Review';
  }
}

async function tryReadTabs(): Promise<TabView[] | undefined> {
  const result = await runCli(['tabs', '--json']);
  return result.ok ? (JSON.parse(result.stdout) as TabView[]) : undefined;
}

async function readTabs(): Promise<TabView[]> {
  return (await tryReadTabs()) ?? [];
}

function ticketArg(value: unknown): string | undefined {
  return typeof value === 'string' && TICKET.test(value) ? value.toUpperCase() : undefined;
}

let panel: BrowserWindow | undefined;
// A message sent before the page has loaded is lost: the first show came without its prefix.
let panelLoaded: Promise<void> = Promise.resolve();
let overlays: ReturnType<typeof watchOpens> | undefined;
let tray: Tray | undefined;

function createPanel(): BrowserWindow {
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const window = new BrowserWindow({
    width: Math.min(PANEL_WIDTH, display.workArea.width - 80),
    height: Math.min(PANEL_HEIGHT, display.workArea.height - 80),
    show: false,
    frame: false,
    type: 'panel',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    vibrancy: 'popover',
    visualEffectState: 'active',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  panelLoaded = window.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  window.on('blur', () => window.hide());
  return window;
}

// `reset` clears the search; a failed open brings the panel back as it was, text and all.
async function focusedNow(): Promise<string | undefined> {
  const output = (await aerospace(['list-workspaces', '--focused']))?.trim();
  return output === '' ? undefined : output;
}

async function showPanel(reset = true): Promise<void> {
  panel ??= createPanel();
  const target = panel;
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const { x, y, width, height } = display.workArea;
  const [panelWidth = PANEL_WIDTH, panelHeight = PANEL_HEIGHT] = target.getSize();
  const place = (): void => target.setPosition(Math.round(x + (width - panelWidth) / 2), Math.round(y + (height - panelHeight) / 2));
  place();
  const workspace = await focusedNow();
  const board = await boardUpdate();
  await panelLoaded;
  // The board first, so the panel starts on the column you are on.
  target.webContents.send('board', board);
  if (reset) target.webContents.send('shown', ticketPrefix(), workspace);
  target.show();
  const move = moveToFocusedArgs(target.getMediaSourceId(), workspace);
  // Fails when it is already on that workspace or AeroSpace is not running: then it is in place.
  if (move !== undefined && (await aerospace(move)) !== undefined) place();
  // Without a Dock icon a window's focus() leaves the keys with the app you were in: take them.
  app.focus({ steal: true });
  target.focus();
  target.webContents.focus();
  panel.webContents.send('tabs', await readTabs());
}

function togglePanel(): void {
  if (panel?.isVisible() === true) panel.hide();
  else void showPanel();
}


// The board in the panel: every workspace as a column with the windows on it.
const appIcons = new Map<string, string>();

// Quick Look draws an app bundle as its icon; read once per app.
async function iconOf(bundle: string): Promise<string | undefined> {
  const known = appIcons.get(bundle);
  if (known !== undefined || bundle === '') return known;
  try {
    const image = await nativeImage.createThumbnailFromPath(bundle, { width: 128, height: 128 });
    const url = image.isEmpty() ? (await app.getFileIcon(bundle, { size: 'normal' })).toDataURL() : image.toDataURL();
    appIcons.set(bundle, url);
    return url;
  } catch {
    return undefined;
  }
}

async function boardUpdate(): Promise<BoardUpdate> {
  const output = await aerospace(['list-windows', '--all', '--json', '--format', '%{window-id} %{workspace} %{app-name} %{window-title} %{app-bundle-path}']);
  const windows = output === undefined ? [] : parseBoardWindows(output, OWN_APP);
  const columns = boardColumns(lastTabs ?? (await readTabs()), windows);
  const icons: Record<string, string> = {};
  for (const bundle of new Set(windows.map(window => window.bundle))) {
    const url = await iconOf(bundle);
    if (url !== undefined) icons[bundle] = url;
  }
  return { columns, icons };
}

// While the panel shows: its board follows the windows as they open, close and move.
async function sendBoard(): Promise<void> {
  const window = live(panel);
  if (window?.isVisible() !== true) return;
  const update = await boardUpdate();
  live(window)?.webContents.send('board', update);
}

let lastTabs: TabView[] | undefined;
// The smoke test draws its own tabs in the bar, not the ones on this machine.
let smokeBarTabs: TabView[] | undefined;
const smokeOpens: string[] = [];
let focused: string | undefined;

function updateTray(): void {
  const tabs = lastTabs ?? [];
  const count = needsYou(tabs);
  tray?.setTitle(trayTitle(tabs, focused));
  tray?.setToolTip(count > 0 ? `Sluis: ${count} tab${count === 1 ? '' : 's'} need you` : 'Sluis');
}

// Asked of AeroSpace directly, twice a second: the full tab list is too slow to follow a switch.
// One call gives the focused workspace and the one on the bar's screen.
let watching = false;

async function watchFocus(): Promise<void> {
  // A slow AeroSpace must not pile up looks behind each other.
  if (watching) return;
  watching = true;
  const asked = focusLook.ask();
  const output = await aerospace(VISIBLE_ARGS);
  watching = false;
  // A switch of ours since the question: the answer may be the workspace it just left.
  if (!focusLook.isCurrent(asked)) return;
  const visible = output === undefined ? [] : parseVisible(output);
  const next = focusedOf(visible);
  const nextBar = bar === undefined ? undefined : shownOn(visible, barMonitor);
  if (nextBar !== barHere) {
    barHere = nextBar;
    void followBar();
    sendBar();
  }
  keepBarInPlace();
  if (next !== focused) {
    focused = next;
    if (next !== undefined) {
      history = visit(history, next);
      known.add(next);
    }
    updateTray();
    sendBar();
  }
}

let history = emptyHistory;
const focusLook = latest();
// The workspaces there are now: main, every tab's, and any AeroSpace still has windows on.
let known = new Set<string>([MAIN_WORKSPACE]);

async function readKnown(): Promise<void> {
  const listed = await aerospace(['list-workspaces', '--all']);
  known = new Set([MAIN_WORKSPACE, ...(lastTabs ?? []).map(tab => tab.workspace), ...(listed ?? '').split('\n').map(line => line.trim()).filter(line => line !== '')]);
}

const exists = (workspace: string): boolean => known.has(workspace);

// A workspace back or forward in the history, at once: the workspaces known from the last
// refresh decide what is still there. Looks at the focus asked before the switch is done are
// dropped, so the workspace it left never counts as a new visit and forward stays.
async function travel(by: -1 | 1): Promise<void> {
  const { history: moved, to } = step(history, by, exists);
  if (to === undefined) return;
  focusLook.changed();
  history = moved;
  focused = to;
  sendBar();
  panel?.hide();
  await runCli(['go', to]);
  focusLook.changed();
}

// The bar: a dock down the left edge of the main screen, never focused. AeroSpace gives it a
// workspace once it is clicked and parks it in a corner on every other one, so it moves along.
let bar: BrowserWindow | undefined;
let quitting = false;
let barLoaded: Promise<void> = Promise.resolve();
let barPlace: Rectangle | undefined;
let barMonitor = '';
let barHere: string | undefined;
let battery: Battery | undefined;
const barFile = (): string => path.join(path.dirname(movedFile()), 'bar.json');

function sendBar(): void {
  if (bar === undefined || barPlace === undefined) return;
  const update = {
    tabs: smokeBarTabs ?? lastTabs ?? [],
    here: barHere ?? focused,
    ...(battery !== undefined ? { battery } : {}),
    canGoBack: step(history, -1, exists).to !== undefined,
    canGoForward: step(history, 1, exists).to !== undefined,
  };
  const target = bar;
  void barLoaded.then(() => live(target)?.webContents.send('bar', update));
}

function keepBarInPlace(): void {
  const window = live(bar);
  if (window === undefined || barPlace === undefined) return;
  const now = window.getBounds();
  const want = barPlace;
  if (now.x !== want.x || now.y !== want.y || now.width !== want.width || now.height !== want.height) window.setBounds(want);
}

function placeBar(): void {
  if (bar === undefined) return;
  const display = screen.getPrimaryDisplay();
  barPlace = dockBounds(display);
  barMonitor = display.label;
  keepBarInPlace();
  sendBar();
}

// Fails while AeroSpace has not adopted it yet: then it shows on every workspace already.
async function followBar(): Promise<void> {
  const window = live(bar);
  if (window === undefined) return;
  const move = moveToFocusedArgs(window.getMediaSourceId(), barHere);
  if (move !== undefined) await aerospace(move);
  keepBarInPlace();
}

async function showBar(): Promise<void> {
  if (bar !== undefined) return;
  const display = screen.getPrimaryDisplay();
  barPlace = dockBounds(display);
  barMonitor = display.label;
  const window = new BrowserWindow(barWindowOptions(barPlace, path.join(__dirname, 'preload.cjs')));
  window.setAlwaysOnTop(true, 'screen-saver');
  // Sluis has no Dock icon already; changing the process type would bring the app forward.
  window.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true });
  // The page says when the pointer is over the dock; elsewhere clicks reach the windows below.
  window.setIgnoreMouseEvents(true, { forward: true });
  bar = window;
  // Closed by something else (a close command, cmd+W): it comes back. hideBar clears `bar` first.
  window.on('closed', () => {
    if (bar !== window) return;
    bar = undefined;
    barHere = undefined;
    if (!quitting) void showBar();
  });
  barLoaded = window.loadFile(path.join(__dirname, 'renderer', 'bar.html'));
  await barLoaded;
  if (window.isDestroyed()) return;
  window.showInactive();
  sendBar();
}

function hideBar(): void {
  const window = live(bar);
  bar = undefined;
  barHere = undefined;
  window?.destroy();
}

function readBattery(): void {
  execFile('pmset', ['-g', 'batt'], { timeout: 2000 }, (error, stdout) => {
    const next = error === null ? parseBattery(stdout) : undefined;
    if (JSON.stringify(next) === JSON.stringify(battery)) return;
    battery = next;
    sendBar();
  });
}

function announce(tab: TabView): void {
  if (!Notification.isSupported()) return;
  const notification = new Notification({ title: `${tab.task.ticket} needs you`, body: tab.detail, silent: false });
  notification.on('click', () => void runCli(['open', tab.task.ticket]));
  notification.show();
}

const closeWhenDone: Moved = new Map();
const movedFile = (): string => path.join(smoke ? progressDir : path.join(os.homedir(), '.sluis'), 'moved.json');

function rememberMove(ticket: string): void {
  closeWhenDone.set(ticket, false);
  saveMoved(movedFile(), closeWhenDone);
}

function notify(title: string, body: string): void {
  if (Notification.isSupported()) new Notification({ title, body, silent: false }).show();
}

// The same check as closing from the panel: work that is left keeps the tab open.
async function closeMovedTab(ticket: string): Promise<void> {
  const check = await runCli(['close', ticket, '--check']);
  const warnings = check.ok ? (JSON.parse(check.stdout) as string[]) : [check.message];
  if (warnings.length > 0) {
    notify(`${ticket} moved, tab left open`, warnings.join('; '));
    return;
  }
  const result = await runCli(['close', ticket, '--force']);
  notify(result.ok ? `${ticket} moved and closed` : `${ticket} moved, tab left open`, result.message);
  void refresh();
}

async function refresh(): Promise<void> {
  // A failed read keeps the last list, so the next good one does not announce old news.
  const tabs = await tryReadTabs();
  if (tabs === undefined) return;
  const before = JSON.stringify([...closeWhenDone]);
  const { close, forget } = tabsToClose(closeWhenDone, tabs);
  for (const ticket of [...close, ...forget]) closeWhenDone.delete(ticket);
  if (JSON.stringify([...closeWhenDone]) !== before) saveMoved(movedFile(), closeWhenDone);
  for (const ticket of close) void closeMovedTab(ticket);
  for (const tab of newlyNeedingYou(lastTabs, tabs, focused)) if (!close.includes(tab.task.ticket)) announce(tab);
  lastTabs = tabs;
  await readKnown();
  updateTray();
  sendBar();
  const shown = live(panel);
  if (shown?.isVisible() === true) shown.webContents.send('tabs', tabs);
  void sendBoard();
}

// AeroSpace's own menu bar item is hidden on this machine; this is the one thing it was used for.
function reloadAerospace(): void {
  execFile('aerospace', ['reload-config'], { env: cliEnv, timeout: 5000 }, (error, _stdout, stderr) => {
    if (error !== null) dialog.showErrorBox('AeroSpace config not reloaded', stderr.trim() || error.message);
  });
}

function testNotification(): void {
  if (!Notification.isSupported()) {
    dialog.showErrorBox('Sluis', 'This Mac does not let Sluis show notifications.');
    return;
  }
  new Notification({
    title: 'Sluis can reach you',
    body: 'You get a ping like this when a tab you are not on needs you.',
    silent: false,
  }).show();
}

function trayMenu(shortcutOk: boolean): Menu {
  return Menu.buildFromTemplate([
    { label: `Open Panel  ${shortcutOk ? SHORTCUT_LABEL : '(shortcut taken by another app)'}`, click: () => void showPanel() },
    { label: 'Back  ⌃⌘[', click: () => void travel(-1) },
    { label: 'Forward  ⌃⌘]', click: () => void travel(1) },
    { type: 'separator' },
    {
      label: 'Show Sluis Dock',
      type: 'checkbox',
      checked: bar !== undefined || loadBarShown(barFile()),
      click: item => {
        saveBarShown(barFile(), item.checked);
        if (item.checked) void showBar();
        else hideBar();
      },
    },
    { label: 'Reload AeroSpace Config', click: reloadAerospace },
    { label: 'Send Test Notification', click: testNotification },
    { type: 'separator' },
    {
      label: 'Open at Login',
      type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ openAtLogin: item.checked }),
    },
    { type: 'separator' },
    { label: 'Quit Sluis', role: 'quit' },
  ]);
}

let readingChecks = false;

async function readChecks(): Promise<void> {
  if (smoke || readingChecks) return;
  readingChecks = true;
  try {
    await runCli(['checks']);
  } finally {
    readingChecks = false;
  }
  void refresh();
}

async function afterFailedOpen(ticket: string): Promise<void> {
  overlays?.dismiss(ticket);
  await showPanel(false);
}

ipcMain.handle('tabs', () => readTabs());
ipcMain.handle('open', async (event, value: unknown): Promise<CliResult> => {
  const ticket = ticketArg(value);
  if (ticket === undefined) return { ok: false, message: 'Not a ticket key.' };
  // From the bar while the panel is open: the panel keeps the focus (the bar never takes it)
  // and, being a window on the workspace you leave, pulls you back there after the switch.
  if (event.sender === live(bar)?.webContents) panel?.hide();
  if (smoke) {
    smokeOpens.push(ticket);
    return { ok: true, message: '' };
  }
  const result = await runCli(['open', ticket]);
  if (result.ok) panel?.hide();
  else await afterFailedOpen(ticket);
  // A switch from the bar: it follows at once, not at the next look.
  void watchFocus();
  void refresh();
  return { ok: result.ok, message: result.message };
});
ipcMain.handle('idea', async (_event, value: unknown): Promise<CliResult> => {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, message: 'Type the idea first.' };
  const result = await runCli(['idea', value]);
  if (result.ok) panel?.hide();
  else await showPanel(false);
  void refresh();
  return { ok: result.ok, message: result.message };
});
// Details go as one argument, never through a shell: line breaks and quotes reach the CLI as typed.
function detailsArgs(details: unknown): string[] {
  return typeof details === 'string' && details.trim() !== '' ? ['--details', details] : [];
}

ipcMain.handle('session', async (_event, value: unknown, details: unknown): Promise<CliResult> => {
  const result = await runCli(['session', ...(typeof value === 'string' && value.trim() !== '' ? [value] : []), ...detailsArgs(details)]);
  if (result.ok) panel?.hide();
  else await showPanel(false);
  void refresh();
  return { ok: result.ok, message: result.message };
});
ipcMain.handle('run-check', async (_event, value: unknown, check: unknown): Promise<CliResult> => {
  const ticket = ticketArg(value);
  if (ticket === undefined || (check !== 'e2e' && check !== 'alpha')) return { ok: false, message: 'Not a check Sluis can run.' };
  if (smoke) return { ok: true, message: `Asked for /${check}.` };
  const result = await runCli(['check', ticket, check]);
  if (result.ok) setTimeout(() => void readChecks(), AFTER_COMMAND_MS);
  return { ok: result.ok, message: result.message };
});
ipcMain.handle('open-pr', async (_event, value: unknown): Promise<CliResult> => {
  const ticket = ticketArg(value);
  if (ticket === undefined) return { ok: false, message: 'Not a ticket key.' };
  const result = await leavePanel(`pr ${ticket}`, () => runCli(['pr', ticket]));
  return { ok: result.ok, message: result.message };
});
ipcMain.handle('close-check', async (_event, value: unknown): Promise<string[]> => {
  const ticket = ticketArg(value);
  if (ticket === undefined) return ['Not a ticket key.'];
  const result = await runCli(['close', ticket, '--check']);
  return result.ok ? (JSON.parse(result.stdout) as string[]) : [result.message];
});
ipcMain.handle('close', async (_event, value: unknown): Promise<CliResult> => {
  const ticket = ticketArg(value);
  if (ticket === undefined) return { ok: false, message: 'Not a ticket key.' };
  const result = await runCli(['close', ticket, '--force']);
  void refresh();
  return { ok: result.ok, message: result.message };
});
ipcMain.handle('another', async (_event, value: unknown, details: unknown): Promise<CliResult> => {
  const ticket = ticketArg(value);
  if (ticket === undefined) return { ok: false, message: 'Not a ticket key.' };
  if (smoke) {
    smokeOpens.push(`another ${[ticket, ...detailsArgs(details)].join(' ')}`);
    return { ok: true, message: '' };
  }
  const result = await runCli(['another', ticket, ...detailsArgs(details)]);
  if (result.ok) panel?.hide();
  else notify(`No new session for ${ticket}`, result.message);
  void refresh();
  return { ok: result.ok, message: result.message };
});
ipcMain.on('hide', () => panel?.hide());
ipcMain.on('show-panel', () => void showPanel());
ipcMain.on('pointer-over-dock', (event, over: unknown) => {
  const window = live(bar);
  if (window !== undefined && event.sender === window.webContents) window.setIgnoreMouseEvents(over !== true, { forward: true });
});
// The panel goes before the switch, from the panel too: it is the active app's last window, and
// hiding it after the switch let macOS hand the focus to a window of its own choosing. It comes
// back only to say why a switch failed.
async function leavePanel(target: string, run: () => Promise<CliResult>): Promise<CliResult> {
  panel?.hide();
  if (smoke) {
    smokeOpens.push(live(panel)?.isVisible() === true ? `${target} over the panel` : target);
    return { ok: true, message: '' };
  }
  const result = await run();
  void watchFocus();
  if (!result.ok) await showPanel(false);
  return result;
}

ipcMain.handle('focus-window', async (_event, value: unknown): Promise<CliResult> => {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return { ok: false, message: 'Not a window id.' };
  const result = await leavePanel(`window ${value}`, () => runCli(['window', value]));
  return { ok: result.ok, message: result.message };
});

ipcMain.on('travel', (_event, by: unknown) => {
  if (by !== -1 && by !== 1) return;
  if (smoke) smokeOpens.push(by === -1 ? 'back' : 'forward');
  else void travel(by);
});
ipcMain.handle('go-main', async (): Promise<CliResult> => {
  const result = await leavePanel('main', () => runCli(['go', '0']));
  return { ok: result.ok, message: result.message };
});

ipcMain.handle('board', () => boardUpdate());
ipcMain.handle('move-window', async (_event, id: unknown, workspace: unknown): Promise<CliResult> => {
  if (typeof id !== 'string' || !/^\d+$/.test(id) || typeof workspace !== 'string' || !WORKSPACE.test(workspace)) return { ok: false, message: 'Not a window and a workspace.' };
  const done = await aerospace(['move-node-to-workspace', '--window-id', id, workspace]);
  void sendBoard();
  return done === undefined ? { ok: false, message: `AeroSpace did not move window ${id} to ${workspace}.` } : { ok: true, message: '' };
});
ipcMain.handle('close-window', async (_event, id: unknown): Promise<CliResult> => {
  if (typeof id !== 'string' || !/^\d+$/.test(id)) return { ok: false, message: 'Not a window id.' };
  const done = await aerospace(['close', '--window-id', id]);
  void sendBoard();
  return done === undefined ? { ok: false, message: `AeroSpace did not close window ${id}.` } : { ok: true, message: '' };
});
ipcMain.handle('open-browser', async (_event, workspace: unknown): Promise<CliResult> => {
  if (typeof workspace !== 'string' || !WORKSPACE.test(workspace)) return { ok: false, message: 'Not a workspace.' };
  if (smoke) {
    smokeOpens.push(`browser ${workspace}`);
    return { ok: true, message: '' };
  }
  const result = await runCli(['browser', workspace]);
  void watchFocus();
  return { ok: result.ok, message: result.message };
});
// A native menu under the pointer. Its close can come just before the click on an item, so
// "nothing picked" waits a moment for that click.
ipcMain.handle('pick', (event, items: unknown): Promise<string | undefined> => {
  const window = BrowserWindow.fromWebContents(event.sender);
  const choices = Array.isArray(items)
    ? items.filter((item): item is MenuItem => typeof item === 'object' && item !== null && typeof Reflect.get(item, 'label') === 'string' && typeof Reflect.get(item, 'value') === 'string')
    : [];
  if (window === null || choices.length === 0) return Promise.resolve(undefined);
  return new Promise(resolve => {
    const menu = Menu.buildFromTemplate(choices.map(choice => ({ label: choice.label, click: () => resolve(choice.value) })));
    menu.popup({ window, callback: () => setTimeout(() => resolve(undefined), 200) });
  });
});

function keepOutOfTheWay(window: BrowserWindow): void {
  window.setOpacity(0);
  window.setIgnoreMouseEvents(true);
  window.webContents.setBackgroundThrottling(false);
  window.show = () => window.showInactive();
  window.focus = () => undefined;
  window.setIgnoreMouseEvents = () => undefined;
  window.setOpacity = () => undefined;
}

// The smoke test starts the app as it normally runs, next to an installed copy, and plays a
// fake open into a scratch folder instead of the real one.
const smoke = process.env.SLUIS_SMOKE === 'overlay';
const progressDir = smoke
  ? fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-smoke-'))
  : path.join(os.homedir(), '.sluis', 'progress');

if (!smoke && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.dock?.hide();
  app.on('second-instance', () => void showPanel());
  app.on('activate', () => void showPanel());
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', () => {
    quitting = true;
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  // The smoke run checks the real pages without getting in your way: its windows are
  // see-through, let clicks pass and never take the focus.
  if (smoke) app.on('browser-window-created', (_event, window) => keepOutOfTheWay(window));

  void app.whenReady().then(() => {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'trayTemplate.png')), TRAY_GUID);
    const shortcutOk = globalShortcut.register(SHORTCUT, togglePanel);
    globalShortcut.register(BACK, () => void travel(-1));
    globalShortcut.register(FORWARD, () => void travel(1));
    const menu = trayMenu(shortcutOk);
    tray.on('click', togglePanel);
    tray.on('right-click', () => tray?.popUpContextMenu(menu));
    overlays = watchOpens(progressDir, () => panel?.hide());
    const asksDir = path.join(progressDir, 'asks');
    if (!smoke) for (const [ticket, seenWorking] of loadMoved(movedFile())) closeWhenDone.set(ticket, seenWorking);
    const asks = smoke
      ? watchAsks({ dir: asksDir, aerospace, titleOf: () => 'Smoke test', handoffState: () => 'In Review', onMoved: rememberMove })
      : watchAsks({ aerospace, titleOf, handoffState, onMoved: rememberMove });
    setInterval(() => void refresh(), REFRESH_MS);
    setInterval(() => void watchFocus(), FOCUS_MS);
    void readChecks();
    setInterval(() => void readChecks(), CHECKS_MS);
    if (loadBarShown(barFile())) void showBar();
    readBattery();
    setInterval(readBattery, BATTERY_MS);
    screen.on('display-added', placeBar);
    screen.on('display-removed', placeBar);
    screen.on('display-metrics-changed', placeBar);
    void refresh();
    void showPanel();
    if (smoke) {
      void smokeApp({
        watcher: overlays,
        dir: progressDir,
        panel: () => panel,
        afterFailedOpen,
        asks,
        asksDir,
        bar: () => bar,
        showPanel: () => showPanel(),
        opens: () => smokeOpens,
        exit: code => {
          quitting = true;
          app.exit(code);
        },
        showBarTabs: tabs => {
          smokeBarTabs = tabs;
          sendBar();
        },
      });
    }
  });
}
