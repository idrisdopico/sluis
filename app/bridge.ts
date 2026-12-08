import type { TabView } from '../src/domains/status';

export type CliResult = { ok: boolean; message: string };

export type SluisBridge = {
  tabs: () => Promise<TabView[]>;
  open: (ticket: string) => Promise<CliResult>;
  closeCheck: (ticket: string) => Promise<string[]>;
  close: (ticket: string) => Promise<CliResult>;
  hide: () => void;
  onTabs: (listener: (tabs: TabView[]) => void) => void;
  onShown: (listener: () => void) => void;
};
