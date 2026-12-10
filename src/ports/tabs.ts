export type StoredTab = {
  ticket: string;
  title: string;
  url: string;
  workspace: string;
  dir: string;
  openedAt: string;
  // A draft tab, opened from an idea before its ticket exists.
  idea?: string;
  // The draft id a tab had before it got its ticket: its agent's hooks still name that one.
  contextId?: string;
};

export type TabStore = {
  list: () => StoredTab[];
  save: (tab: StoredTab) => void;
  remove: (ticket: string) => void;
};
