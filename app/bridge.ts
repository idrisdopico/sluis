import type { TabView } from '../src/domains/status';

import type { AskShown } from './ask-view';
import type { BoardColumn } from './board-model';
import type { Battery } from './battery';
import type { OpenStep } from '../src/domains/workspace';

export type CliResult = { ok: boolean; message: string };

export type BarUpdate = { tabs: TabView[]; here: string | undefined; battery?: Battery };

// Icons are data URLs, one per app path.
// `shown`: the board just opened, so it starts on the column you are on.
export type BoardUpdate = { columns: BoardColumn[]; icons: Record<string, string>; here?: string; shown?: boolean };

export type MenuItem = { label: string; value: string };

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
  board: () => Promise<BoardUpdate>;
  onBoard: (listener: (update: BoardUpdate) => void) => void;
  moveWindow: (id: string, workspace: string) => Promise<CliResult>;
  closeWindow: (id: string) => Promise<CliResult>;
  openBrowser: (workspace: string) => Promise<CliResult>;
  pick: (items: MenuItem[]) => Promise<string | undefined>;
  hideBoard: () => void;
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
