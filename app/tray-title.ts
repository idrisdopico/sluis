import type { TabView } from '../src/domains/status';

export function needsYou(tabs: readonly TabView[]): number {
  return tabs.filter(tab => tab.status === 'waiting' || tab.status === 'failed').length;
}

// Where you are, always: the ticket of the focused workspace, or the workspace's own name.
export function trayTitle(tabs: readonly TabView[], focused: string | undefined): string {
  const here = tabs.find(tab => tab.workspace === focused)?.task.ticket ?? focused ?? '';
  const count = needsYou(tabs);
  const text = [here, count > 0 ? `${count} need${count === 1 ? 's' : ''} you` : ''].filter(part => part !== '').join(' · ');
  return text === '' ? '' : ` ${text}`;
}
