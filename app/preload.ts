import { contextBridge, ipcRenderer } from 'electron';

import type { TabView } from '../src/domains/status';

import type { AskShown } from './ask-view';
import type { BarUpdate, BoardUpdate, OpenProgress, SluisBridge } from './bridge';

const bridge: SluisBridge = {
  tabs: () => ipcRenderer.invoke('tabs'),
  open: ticket => ipcRenderer.invoke('open', ticket),
  idea: text => ipcRenderer.invoke('idea', text),
  session: (text, details) => ipcRenderer.invoke('session', text, details),
  closeCheck: ticket => ipcRenderer.invoke('close-check', ticket),
  close: ticket => ipcRenderer.invoke('close', ticket),
  another: (ticket, details) => ipcRenderer.invoke('another', ticket, details),
  runCheck: (ticket, check) => ipcRenderer.invoke('run-check', ticket, check),
  openPullRequest: ticket => ipcRenderer.invoke('open-pr', ticket),
  focusWindow: id => ipcRenderer.invoke('focus-window', id),
  goMain: () => ipcRenderer.invoke('go-main'),
  travel: by => ipcRenderer.send('travel', by),
  board: () => ipcRenderer.invoke('board'),
  onBoard: listener => {
    ipcRenderer.on('board', (_event, update: BoardUpdate) => listener(update));
  },
  moveWindow: (id, workspace) => ipcRenderer.invoke('move-window', id, workspace),
  closeWindow: id => ipcRenderer.invoke('close-window', id),
  openBrowser: workspace => ipcRenderer.invoke('open-browser', workspace),
  pick: items => ipcRenderer.invoke('pick', items),
  hide: () => ipcRenderer.send('hide'),
  showPanel: () => ipcRenderer.send('show-panel'),
  pointerOverDock: over => ipcRenderer.send('pointer-over-dock', over),
  onBar: listener => {
    ipcRenderer.on('bar', (_event, update: BarUpdate) => listener(update));
  },
  onTabs: listener => {
    ipcRenderer.on('tabs', (_event, tabs: TabView[]) => listener(tabs));
  },
  onShown: listener => {
    ipcRenderer.on('shown', (_event, prefix: unknown, workspace: unknown) =>
      listener(typeof prefix === 'string' ? prefix : '', typeof workspace === 'string' ? workspace : undefined),
    );
  },
  onOpenProgress: listener => {
    ipcRenderer.on('open-progress', (_event, progress: OpenProgress) => listener(progress));
  },
  onAsk: listener => {
    ipcRenderer.on('ask', (_event, shown: AskShown) => listener(shown));
  },
  answerAsk: (id, answer) => ipcRenderer.invoke('ask-answer', id, answer),
};

contextBridge.exposeInMainWorld('sluis', bridge);
