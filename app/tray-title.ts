import type { TabView } from '../src/domains/status';

const needsAttention = (tab: TabView): boolean => tab.status === 'waiting' || tab.status === 'failed';

export function needsYou(tabs: readonly TabView[]): number {
  return tabs.filter(needsAttention).length;
}

// Where you are, always: the ticket of the focused workspace, or the workspace's own name.
export function trayTitle(tabs: readonly TabView[], focused: string | undefined): string {
  const here = tabs.find(tab => tab.workspace === focused)?.task.ticket ?? focused ?? '';
  const count = needsYou(tabs);
  const text = [here, count > 0 ? `${count} need${count === 1 ? 's' : ''} you` : ''].filter(part => part !== '').join(' · ');
  return text === '' ? '' : ` ${text}`;
}

// Tabs that started needing you since the last look, except the one you are on. Nothing on
// the first look, so starting the app does not announce what was already waiting.
export function newlyNeedingYou(
  before: readonly TabView[] | undefined,
  now: readonly TabView[],
  focused: string | undefined,
): TabView[] {
  if (before === undefined) return [];
  const already = new Set(before.filter(needsAttention).map(tab => `${tab.task.ticket} ${tab.detail}`));
  return now.filter(
    tab => needsAttention(tab) && tab.workspace !== focused && !already.has(`${tab.task.ticket} ${tab.detail}`),
  );
}
