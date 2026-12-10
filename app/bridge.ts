import type { TabView } from '../src/domains/status';
import type { OpenStep } from '../src/domains/workspace';

export type CliResult = { ok: boolean; message: string };

export type OpenProgress =
  | { type: 'start'; ticket: string }
  | { type: 'step'; step: OpenStep }
  | { type: 'failed'; message: string }
  | { type: 'finish' };

export type SluisBridge = {
  tabs: () => Promise<TabView[]>;
  open: (ticket: string) => Promise<CliResult>;
  closeCheck: (ticket: string) => Promise<string[]>;
  close: (ticket: string) => Promise<CliResult>;
  focusWindow: (id: string) => Promise<CliResult>;
  goMain: () => Promise<CliResult>;
  hide: () => void;
  onTabs: (listener: (tabs: TabView[]) => void) => void;
  onShown: (listener: (prefix: string, workspace: string | undefined) => void) => void;
  onOpenProgress: (listener: (event: OpenProgress) => void) => void;
};
