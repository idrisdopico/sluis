// The workspaces you were on, as a browser keeps the pages: back and forward step through them.
// `arriving` is where back or forward just went: until you are there, a look at the focus that
// started before the switch still reports the old workspace, and must not count as a visit.
export type History = { entries: readonly string[]; index: number; arriving?: { workspace: string; until: number } };

export const emptyHistory: History = { entries: [], index: -1 };

const LIMIT = 50;
const ARRIVE_MS = 1500;

// Somewhere new after going back drops what was ahead, as a link does in a browser.
export function visit(history: History, workspace: string, now = Date.now()): History {
  const { arriving } = history;
  if (arriving !== undefined && now < arriving.until) {
    return workspace === arriving.workspace ? { entries: history.entries, index: history.index } : history;
  }
  if (history.entries[history.index] === workspace) return arriving === undefined ? history : { entries: history.entries, index: history.index };
  const entries = [...history.entries.slice(0, history.index + 1), workspace].slice(-LIMIT);
  return { entries, index: entries.length - 1 };
}

// Skips workspaces that are gone (a closed tab); nothing that way leaves the history as it is.
export function step(history: History, by: -1 | 1, exists: (workspace: string) => boolean, now = Date.now()): { history: History; to?: string } {
  for (let index = history.index + by; index >= 0 && index < history.entries.length; index += by) {
    const to = history.entries[index];
    if (to !== undefined && to !== history.entries[history.index] && exists(to)) {
      return { history: { entries: history.entries, index, arriving: { workspace: to, until: now + ARRIVE_MS } }, to };
    }
  }
  return { history };
}
