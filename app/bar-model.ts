import type { TabStatus, TabView } from '../src/domains/status';

import { isCurrent } from './current-tab';

export type BarPill = {
  ticket: string;
  status: TabStatus;
  current: boolean;
  // A line before it: the first tab of another kind (tickets, ideas, sessions).
  groupStart: boolean;
  title?: string;
  note?: string;
};

export type BarView = {
  pills: BarPill[];
  more?: { count: number; status: TabStatus };
  // On a screen with a notch, what needs you sits right of it, next to the clock.
  attention?: { ticket: string; status: TabStatus; note: string };
};

export type BarInput = {
  tabs: readonly TabView[];
  here: string | undefined;
  // Room for the tabs, in px, as the page measured it.
  width: number;
  notch: boolean;
};

const URGENCY: readonly TabStatus[] = ['waiting', 'failed', 'working', 'done'];

// Estimates for 13 px semibold text, slightly generous, so a pill is never clipped.
const CHAR_PX = 8;
const PILL_PX = 37;
const GAP_PX = 4;
const DIVIDER_PX = 17;
const TITLE_MAX_PX = 220;
const NOTE_MAX_PX = 160;
const MORE_PX = 56;

const needsYou = (status: TabStatus): boolean => status === 'waiting' || status === 'failed';

const text = (value: string, max: number): number => Math.min(value.length * CHAR_PX, max);

export function pillWidth(pill: BarPill): number {
  const extras = [pill.title !== undefined ? text(pill.title, TITLE_MAX_PX) : 0, pill.note !== undefined ? text(pill.note, NOTE_MAX_PX) : 0];
  return PILL_PX + pill.ticket.length * CHAR_PX + extras.reduce((sum, px) => sum + (px > 0 ? px + 7 : 0), 0);
}

function rowWidth(pills: readonly BarPill[]): number {
  return pills.reduce((sum, pill, index) => sum + pillWidth(pill) + (index > 0 ? GAP_PX : 0) + (pill.groupStart ? DIVIDER_PX : 0), 0);
}

function withGroups(pills: readonly (Omit<BarPill, 'groupStart'> & { kind: string })[]): BarPill[] {
  return pills.map(({ kind, ...pill }, index) => ({ ...pill, groupStart: index > 0 && pills[index - 1]?.kind !== kind }));
}

export function mostUrgent(statuses: readonly TabStatus[]): TabStatus | undefined {
  return URGENCY.find(status => statuses.includes(status));
}

export function barView({ tabs, here, width, notch }: BarInput): BarView {
  const all = tabs.map(tab => {
    const current = isCurrent(tab, here);
    const note = !notch && !current && needsYou(tab.status) && tab.detail !== '' ? tab.detail : undefined;
    return {
      kind: tab.draft ?? 'ticket',
      ticket: tab.task.ticket,
      status: tab.status,
      current,
      ...(current ? { title: tab.title } : {}),
      ...(note !== undefined ? { note } : {}),
    };
  });
  const asking = notch ? tabs.find(tab => needsYou(tab.status) && !isCurrent(tab, here) && tab.detail !== '') : undefined;
  const attention = asking === undefined ? {} : { attention: { ticket: asking.task.ticket, status: asking.status, note: asking.detail } };

  if (rowWidth(withGroups(all)) <= width) return { pills: withGroups(all), ...attention };

  // The current tab always shows; the others fill the room in their order, the rest go in "+N".
  const budget = width - MORE_PX - GAP_PX;
  const kept = new Set(all.filter(pill => pill.current).map(pill => pill.ticket));
  for (const pill of all) {
    if (kept.has(pill.ticket)) continue;
    const trial = all.filter(candidate => kept.has(candidate.ticket) || candidate === pill);
    if (rowWidth(withGroups(trial)) <= budget) kept.add(pill.ticket);
  }
  const shown = all.filter(pill => kept.has(pill.ticket));
  const hidden = all.filter(pill => !kept.has(pill.ticket));
  const status = mostUrgent(hidden.map(pill => pill.status));
  return {
    pills: withGroups(shown),
    ...(status !== undefined ? { more: { count: hidden.length, status } } : {}),
    ...attention,
  };
}

export function clockText(now: Date, locale?: string): { date: string; time: string } {
  const date = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(now).replace(',', '');
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return { date, time };
}
