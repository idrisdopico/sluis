export type StoredTab = {
  ticket: string;
  title: string;
  url: string;
  workspace: string;
  dir: string;
  openedAt: string;
  // Its task colour, an index below TAB_COLORS, chosen when it opened.
  color?: number;
  // A draft tab, opened from an idea before its ticket exists.
  idea?: string;
  // A session without a ticket or flow.
  free?: true;
  // The draft id a tab had before it got its ticket: its agent's hooks still name that one.
  contextId?: string;
  // The terminal window seen when the tab opened: its title is the agent's to change.
  terminalId?: string;
  // The ticket page's window, known the same way.
  browserId?: string;
  // The window Sluis opened for the ticket's PR: browsers shorten window titles, so it is known by id.
  pullRequestWindow?: string;
  // More agent terminals in the same workspace, numbered from 2, each with its window.
  sessions?: { number: number; terminalId?: string }[];
};

export type TabStore = {
  list: () => StoredTab[];
  save: (tab: StoredTab) => void;
  remove: (ticket: string) => void;
};
