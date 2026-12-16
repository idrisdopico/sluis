import type { TabStatus, TabView } from '../src/domains/status';

import { isCurrent } from './current-tab';

export type DockKind = 'ticket' | 'idea' | 'session';

export type DockSession = {
  ticket: string;
  number: number;
  // Its terminal: a click focuses it. Without one, a click opens the ticket's tab.
  windowId?: string;
  status: TabStatus;
  title: string;
  detail: string;
};

export type DockTile = {
  kind: DockKind;
  ticket: string;
  // What the tile shows: a ticket's number; ideas and sessions show an icon instead.
  label: string;
  // A word from the title under the number, to tell tickets apart without a hover.
  short: string;
  // Its task colour (an index), for the stripe and the word; status keeps the fill.
  color?: number;
  status: TabStatus;
  current: boolean;
  // A line above it: the first tile of another kind (tickets, ideas, sessions).
  groupStart: boolean;
  title: string;
  detail: string;
  // Shown beside the tile without a hover: a tab you are not on that needs you.
  callout: boolean;
  // More than one when the tab has several agent terminals: they stack.
  sessions: DockSession[];
};

export type DockView = {
  tiles: DockTile[];
  more?: { count: number; status: TabStatus };
};

export type DockInput = {
  tabs: readonly TabView[];
  here: string | undefined;
  // Room for the tiles, in px, as the page measured it.
  height: number;
};

type Tile = Omit<DockTile, 'groupStart'>;

const URGENCY: readonly TabStatus[] = ['waiting', 'failed', 'working', 'done'];

export const TILE_PX = 32;
export const GAP_PX = 8;
// A divider is 1 px with a gap below it.
export const DIVIDER_PX = 1 + GAP_PX;

const needsYou = (status: TabStatus): boolean => status === 'waiting' || status === 'failed';

export function mostUrgent(statuses: readonly TabStatus[]): TabStatus | undefined {
  return URGENCY.find(status => statuses.includes(status));
}

function label(kind: DockKind, ticket: string): string {
  return kind === 'ticket' ? (/-(\d+)$/.exec(ticket)?.[1] ?? ticket) : '';
}

const SHORT_CHARS = 4;
const SKIPPED = new Set(['game', 'games', 'add', 'fix', 'update', 'create', 'remove', 'make', 'show', 'use', 'the', 'and', 'for']);

// The first word of the title that says something: not a [TAG], the project's own name, a
// short word or a verb most titles start with.
export function shortName(title: string, ticket: string): string {
  const project = ticket.split('-')[0]?.toLowerCase();
  const words = title
    .replace(/\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  const word = words.find(candidate => candidate.length >= 3 && candidate !== project && !SKIPPED.has(candidate));
  return (word ?? '').slice(0, SHORT_CHARS);
}

function stackDetail(sessions: readonly DockSession[]): string {
  const asking = sessions.filter(session => needsYou(session.status)).length;
  return `${sessions.length} sessions${asking > 0 ? ` · ${asking} need${asking === 1 ? 's' : ''} you` : ''}`;
}

function sessionsOf(tab: TabView): DockSession[] {
  const base = { ticket: tab.task.ticket, title: tab.title };
  if (tab.sessions === undefined) return [{ ...base, number: 1, status: tab.status, detail: tab.detail }];
  return tab.sessions.map(({ number, windowId, status, detail }) => ({ ...base, number, ...(windowId !== undefined ? { windowId } : {}), status, detail }));
}

function tileOf(tab: TabView, here: string | undefined): Tile {
  const kind = tab.draft ?? 'ticket';
  const current = isCurrent(tab, here);
  const sessions = sessionsOf(tab);
  return {
    kind,
    ticket: tab.task.ticket,
    label: label(kind, tab.task.ticket),
    short: kind === 'ticket' ? shortName(tab.title, tab.task.ticket) : '',
    ...(tab.color !== undefined ? { color: tab.color } : {}),
    status: tab.status,
    current,
    title: tab.title,
    detail: sessions.length === 1 ? tab.detail : stackDetail(sessions),
    callout: !current && needsYou(tab.status) && tab.detail !== '',
    sessions,
  };
}

function withGroups(tiles: readonly Tile[]): DockTile[] {
  return tiles.map((tile, index) => ({ ...tile, groupStart: index > 0 && tiles[index - 1]?.kind !== tile.kind }));
}

export function columnHeight(tiles: readonly DockTile[]): number {
  return tiles.reduce((sum, tile, index) => sum + TILE_PX + (index > 0 ? GAP_PX : 0) + (tile.groupStart ? DIVIDER_PX : 0), 0);
}

export function dockView({ tabs, here, height }: DockInput): DockView {
  const all = tabs.map(tab => tileOf(tab, here));
  if (columnHeight(withGroups(all)) <= height) return { tiles: withGroups(all) };

  // The current tile always shows; the others fill the room in their order, the rest go in "+N".
  const budget = height - TILE_PX - GAP_PX;
  const kept = new Set(all.filter(tile => tile.current));
  for (const tile of all) {
    if (kept.has(tile)) continue;
    if (columnHeight(withGroups(all.filter(candidate => kept.has(candidate) || candidate === tile))) <= budget) kept.add(tile);
  }
  const hidden = all.filter(tile => !kept.has(tile));
  const status = mostUrgent(hidden.map(tile => tile.status));
  return {
    tiles: withGroups(all.filter(tile => kept.has(tile))),
    ...(status !== undefined ? { more: { count: hidden.length, status } } : {}),
  };
}

export function dateText(now: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' }).format(now).replace(',', '');
}

export function clockText(now: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}

export const CALLOUT_MS = 8000;

// When each tab's note first showed. The same note keeps its time for as long as the tab
// needs you, also while you are on it; a new one starts again. One that starts while you are
// on its tab counts as seen.
export type CalloutsSeen = ReadonlyMap<string, { note: string; since: number }>;

export function calloutsSeen(tiles: readonly DockTile[], seen: CalloutsSeen, now: number): CalloutsSeen {
  const next = new Map<string, { note: string; since: number }>();
  for (const tile of tiles) {
    if (!needsYou(tile.status) || tile.detail === '') continue;
    const note = `${tile.status}|${tile.detail}`;
    const before = seen.get(tile.ticket);
    const since = before?.note === note ? before.since : tile.current ? now - CALLOUT_MS : now;
    next.set(tile.ticket, { note, since });
  }
  return next;
}

export function calloutShown(seen: CalloutsSeen, ticket: string, now: number): boolean {
  const entry = seen.get(ticket);
  return entry !== undefined && now - entry.since < CALLOUT_MS;
}

// The next moment a shown note goes away, to draw the dock again then.
export function nextCalloutEnd(seen: CalloutsSeen, now: number): number | undefined {
  const ends = [...seen.values()].map(entry => entry.since + CALLOUT_MS).filter(end => end > now);
  return ends.length === 0 ? undefined : Math.min(...ends);
}
