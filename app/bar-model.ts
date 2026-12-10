import type { TabStatus, TabView } from '../src/domains/status';

import { isCurrent } from './current-tab';

export type DockKind = 'ticket' | 'idea' | 'session';

export type DockSession = {
  ticket: string;
  status: TabStatus;
  current: boolean;
  title: string;
  detail: string;
};

export type DockTile = {
  kind: DockKind;
  ticket: string;
  // What the tile shows: a ticket's number; ideas and sessions show an icon instead.
  label: string;
  status: TabStatus;
  current: boolean;
  // A line above it: the first tile of another kind (tickets, ideas, sessions).
  groupStart: boolean;
  title: string;
  detail: string;
  // Shown beside the tile without a hover: a tab you are not on that needs you.
  callout: boolean;
  // More than one when several tabs are for the same ticket: they stack.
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

export const TILE_PX = 44;
export const GAP_PX = 12;
// A divider is 1 px with a gap below it.
export const DIVIDER_PX = 1 + GAP_PX;

const needsYou = (status: TabStatus): boolean => status === 'waiting' || status === 'failed';

export function mostUrgent(statuses: readonly TabStatus[]): TabStatus | undefined {
  return URGENCY.find(status => statuses.includes(status));
}

function label(kind: DockKind, ticket: string): string {
  return kind === 'ticket' ? (/-(\d+)$/.exec(ticket)?.[1] ?? ticket) : '';
}

function stackDetail(sessions: readonly DockSession[]): string {
  const asking = sessions.filter(session => needsYou(session.status)).length;
  return `${sessions.length} sessions${asking > 0 ? ` · ${asking} need${asking === 1 ? 's' : ''} you` : ''}`;
}

// Sessions arrive in viewTabs order, the one that needs you most first.
function tileOf(kind: DockKind, first: DockSession, sessions: DockSession[]): Tile {
  const status = mostUrgent(sessions.map(session => session.status)) ?? first.status;
  const current = sessions.some(session => session.current);
  return {
    kind,
    ticket: first.ticket,
    label: label(kind, first.ticket),
    status,
    current,
    title: first.title,
    detail: sessions.length === 1 ? first.detail : stackDetail(sessions),
    callout: !current && needsYou(status) && first.detail !== '',
    sessions,
  };
}

function tilesOf(tabs: readonly TabView[], here: string | undefined): Tile[] {
  const groups = new Map<string, { kind: DockKind; sessions: DockSession[] }>();
  for (const tab of tabs) {
    const session = { ticket: tab.task.ticket, status: tab.status, current: isCurrent(tab, here), title: tab.title, detail: tab.detail };
    const group = groups.get(tab.task.ticket);
    if (group === undefined) groups.set(tab.task.ticket, { kind: tab.draft ?? 'ticket', sessions: [session] });
    else group.sessions.push(session);
  }
  return [...groups.values()].flatMap(({ kind, sessions }) => {
    const first = sessions[0];
    return first === undefined ? [] : [tileOf(kind, first, sessions)];
  });
}

function withGroups(tiles: readonly Tile[]): DockTile[] {
  return tiles.map((tile, index) => ({ ...tile, groupStart: index > 0 && tiles[index - 1]?.kind !== tile.kind }));
}

export function columnHeight(tiles: readonly DockTile[]): number {
  return tiles.reduce((sum, tile, index) => sum + TILE_PX + (index > 0 ? GAP_PX : 0) + (tile.groupStart ? DIVIDER_PX : 0), 0);
}

export function dockView({ tabs, here, height }: DockInput): DockView {
  const all = tilesOf(tabs, here);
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

export function clockText(now: Date, locale?: string): string {
  return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
}
