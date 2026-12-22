// The workspaces you were on, as a browser keeps the pages: back and forward step through them.
export type History = { entries: readonly string[]; index: number };

export const emptyHistory: History = { entries: [], index: -1 };

const LIMIT = 50;

// Somewhere new after going back drops what was ahead, as a link does in a browser.
export function visit(history: History, workspace: string): History {
  if (history.entries[history.index] === workspace) return history;
  const entries = [...history.entries.slice(0, history.index + 1), workspace].slice(-LIMIT);
  return { entries, index: entries.length - 1 };
}

// Skips workspaces that are gone (a closed tab); nothing that way leaves the history as it is.
export function step(history: History, by: -1 | 1, exists: (workspace: string) => boolean): { history: History; to?: string } {
  for (let index = history.index + by; index >= 0 && index < history.entries.length; index += by) {
    const to = history.entries[index];
    if (to !== undefined && to !== history.entries[history.index] && exists(to)) return { history: { ...history, index }, to };
  }
  return { history };
}
