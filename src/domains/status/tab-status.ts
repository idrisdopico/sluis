import type { Task } from '../task';

import type { DoneCheck } from './done-checks';

export type TabStatus = 'waiting' | 'failed' | 'working' | 'done';

export type TabWindow = { id: string; app: string; title: string };

// What the agent session in a tab last reported through its hooks.
// `stopped`: the agent ended its turn, which a question or a permission prompt is not.
export type AgentSession = { waiting: boolean; stopped?: true; message?: string };

// A second or later agent terminal in the same tab, numbered from 2; `windowId` is its terminal.
export type ExtraSession = { number: number; windowId: string; session?: AgentSession };

export type Tab = {
  task: Task;
  session?: AgentSession;
  // The first session's terminal, when it is known.
  terminalId?: string;
  extraSessions?: ExtraSession[];
  title: string;
  workspace: string;
  windows: TabWindow[];
  current: boolean;
  // When the tab was opened (ISO time): tabs keep this order, so a tile stays where it is.
  openedAt?: string;
  // Its task colour, an index below TAB_COLORS: the same in the dock and the panel.
  color?: number;
  // Opened from an idea (no ticket exists yet), or a session that never gets one.
  draft?: 'idea' | 'session';
  // What still has to be true before the ticket counts as done; only for a ticket with facts read.
  checks?: DoneCheck[];
  // The number of the ticket's PR, once Sluis has read it.
  pullRequest?: number;
};

export type SessionView = { number: number; windowId?: string; status: TabStatus; detail: string };

// The tab's status is that of the session that needs you most. With more than one session,
// `sessions` has each, the first first.
export type TabView = Tab & {
  status: TabStatus;
  detail: string;
  sessions?: SessionView[];
};

const ORDER: Record<TabStatus, number> = { waiting: 0, failed: 1, working: 2, done: 3 };

type TabKind = 'ticket' | 'idea' | 'session';

const KIND_ORDER: Record<TabKind, number> = { ticket: 0, idea: 1, session: 2 };

function tabKind(tab: Pick<Tab, 'draft'>): TabKind {
  return tab.draft ?? 'ticket';
}

export function statusOf(task: Task, session?: AgentSession): { status: TabStatus; detail: string } {
  if (task.failure !== undefined) return { status: 'failed', detail: task.failure };
  if (task.question !== undefined) return { status: 'waiting', detail: task.question };
  if (task.finished || task.stage === 'ready') {
    return { status: 'done', detail: task.finished ? 'Finished' : 'PR ready for review' };
  }
  if (session?.waiting === true) return { status: 'waiting', detail: session.message ?? 'Claude stopped' };
  if (task.stage === 'plan' && !task.planApproved) {
    return { status: 'working', detail: 'Planning' };
  }
  return { status: 'working', detail: task.stage === 'review' ? 'Proving the criteria' : 'Building' };
}

const RECENT_MS = 15 * 60 * 1000;

export function closeWarnings(view: TabView, pendingWork: readonly string[], now: number): string[] {
  const updatedAt = view.task.updatedAt;
  const recentlyActive =
    view.status === 'working' && updatedAt !== undefined && now - updatedAt < RECENT_MS;
  return [
    ...(recentlyActive
      ? [`An agent may still be working: ${view.detail}, last update ${Math.round((now - updatedAt) / 60000)} min ago`]
      : []),
    ...pendingWork,
  ];
}

// A session's agent reports nothing before its first message, so no report means it waits for one.
function draftStatus(tab: Tab, view: { status: TabStatus; detail: string }): { status: TabStatus; detail: string } {
  if (tab.draft === 'idea' && view.detail === 'Planning') return { ...view, detail: 'Planning your idea' };
  if (tab.draft === 'session' && tab.session === undefined) return { status: 'waiting', detail: 'Ready for your first message' };
  if (tab.draft === 'session' && view.status === 'working') return { ...view, detail: 'Your own session, no ticket' };
  return view;
}

// A session the developer just added has reported nothing yet: it waits for its first message.
function extraStatus(task: Task, extra: ExtraSession): { status: TabStatus; detail: string } {
  const view = statusOf(task, extra.session);
  return extra.session === undefined && view.status === 'working' ? { status: 'waiting', detail: 'Ready for your first message' } : view;
}

function sessionsOf(tab: Tab): SessionView[] {
  return [
    { number: 1, ...(tab.terminalId !== undefined ? { windowId: tab.terminalId } : {}), ...draftStatus(tab, statusOf(tab.task, tab.session)) },
    ...(tab.extraSessions ?? []).map(extra => ({ number: extra.number, windowId: extra.windowId, ...extraStatus(tab.task, extra) })),
  ];
}

function mostUrgentSession(sessions: readonly SessionView[]): SessionView | undefined {
  return [...sessions].sort((a, b) => ORDER[a.status] - ORDER[b.status])[0];
}

// The flow saying the work is done is not enough: a ticket is done once every check passed.
// Until then it needs you for what is left, or waits on what is running.
export function provenStatus(view: { status: TabStatus; detail: string }, checks: readonly DoneCheck[] | undefined): { status: TabStatus; detail: string } {
  if (view.status !== 'done' || checks === undefined) return view;
  const failed = checks.filter(check => check.state === 'failed');
  if (failed.length > 0) return { status: 'failed', detail: failed.map(check => `${check.label}: ${check.detail}`).join(' · ') };
  const todo = checks.filter(check => check.state === 'todo');
  if (todo.length > 0) return { status: 'waiting', detail: `Not done yet: ${todo.map(check => check.label).join(', ')}` };
  const running = checks.filter(check => check.state === 'running');
  if (running.length > 0) return { status: 'working', detail: `Waiting on ${running.map(check => check.label).join(', ')}` };
  return { ...view, detail: `${view.detail} · every check passed` };
}

export function viewTabs(tabs: readonly Tab[]): TabView[] {
  return tabs
    .map(tab => {
      const sessions = sessionsOf(tab);
      const top = provenStatus(mostUrgentSession(sessions) ?? { status: 'working' as const, detail: '' }, tab.checks);
      return { ...tab, status: top.status, detail: top.detail, ...(sessions.length > 1 ? { sessions } : {}) };
    })
    .sort(
      (a, b) =>
        KIND_ORDER[tabKind(a)] - KIND_ORDER[tabKind(b)] ||
        (a.openedAt ?? '').localeCompare(b.openedAt ?? '') ||
        a.task.ticket.localeCompare(b.task.ticket),
    );
}
