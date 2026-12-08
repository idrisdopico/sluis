import { STAGES } from '../domains/task';
import type { TabStatus, TabView } from '../domains/status';
import { isTicketKey } from '../domains/workspace';

type AlfredItem = {
  uid: string;
  title: string;
  subtitle: string;
  arg: string;
  autocomplete: string;
  valid: boolean;
};

const LABEL: Record<TabStatus, string> = {
  waiting: 'Waiting for you',
  failed: 'Failed',
  working: 'Working',
  done: 'Done',
};

export function stageBar(stageIndex: number): string {
  return STAGES.map((_, i) => (i <= stageIndex ? '●' : '○')).join('');
}

function itemFor(view: TabView, index: number): AlfredItem {
  const stage = STAGES[view.task.stageIndex] ?? '';
  const hotkey = index < 9 ? `  ⌥${index + 1}` : '';
  return {
    uid: view.task.ticket,
    title: `${view.task.ticket}  ${view.title}`,
    subtitle: `${LABEL[view.status]} · ${view.detail} · ${stageBar(view.task.stageIndex)} ${stage}${hotkey}`,
    arg: view.task.ticket,
    autocomplete: view.task.ticket,
    valid: true,
  };
}

function matches(view: TabView, query: string): boolean {
  return `${view.task.ticket} ${view.title}`.toLowerCase().includes(query.toLowerCase());
}

export function alfredItems(views: readonly TabView[], query: string): { rerun: number; items: AlfredItem[] } {
  const trimmed = query.trim();
  const key = trimmed.toUpperCase();
  const hits = views.filter(view => trimmed === '' || matches(view, trimmed));
  const items = hits.map(itemFor);
  const isNew = isTicketKey(key) && !views.some(view => view.task.ticket === key);

  if (isNew) {
    items.unshift({
      uid: `new-${key}`,
      title: `Open new tab for ${key}`,
      subtitle: 'Loads the ticket, makes a clean workspace and starts the flow',
      arg: key,
      autocomplete: key,
      valid: true,
    });
  }
  if (items.length === 0) {
    items.push({
      uid: 'empty',
      title: 'No tab matches',
      subtitle: 'Type a ticket key, like ABC-123, to open a new one',
      arg: '',
      autocomplete: trimmed,
      valid: false,
    });
  }
  return { rerun: 1, items };
}
