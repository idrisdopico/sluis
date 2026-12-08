export type StoredTab = {
  ticket: string;
  title: string;
  url: string;
  workspace: string;
  dir: string;
  openedAt: string;
};

export type TabStore = {
  list: () => StoredTab[];
  save: (tab: StoredTab) => void;
  remove: (ticket: string) => void;
};
