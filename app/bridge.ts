import type { TabView } from '../src/domains/status';

import type { AskShown } from './ask-view';
import type { Battery } from './battery';
import type { OpenStep } from '../src/domains/workspace';

export type CliResult = { ok: boolean; message: string };

export type BarUpdate = { tabs: TabView[]; here: string | undefined; battery?: Battery };

export type OpenProgress =
  | { type: 'start'; ticket: string }
  | { type: 'step'; step: OpenStep }
  | { type: 'failed'; message: string }
  | { type: 'finish' };

export type SluisBridge = {
  tabs: () => Promise<TabView[]>;
  open: (ticket: string) => Promise<CliResult>;
  idea: (text: string) => Promise<CliResult>;
  session: (text: string) => Promise<CliResult>;
  closeCheck: (ticket: string) => Promise<string[]>;
  close: (ticket: string) => Promise<CliResult>;
  another: (ticket: string) => Promise<CliResult>;
  runCheck: (ticket: string, check: 'e2e' | 'alpha') => Promise<CliResult>;
  openPullRequest: (ticket: string) => Promise<CliResult>;
  focusWindow: (id: string) => Promise<CliResult>;
  goMain: () => Promise<CliResult>;
  hide: () => void;
  showPanel: () => void;
  pointerOverDock: (over: boolean) => void;
  onBar: (listener: (update: BarUpdate) => void) => void;
  onTabs: (listener: (tabs: TabView[]) => void) => void;
  onShown: (listener: (prefix: string, workspace: string | undefined) => void) => void;
  onOpenProgress: (listener: (event: OpenProgress) => void) => void;
  onAsk: (listener: (shown: AskShown) => void) => void;
  answerAsk: (id: string, answer: 'yes' | 'no') => Promise<void>;
};
