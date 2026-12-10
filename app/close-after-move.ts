import type { TabView } from '../src/domains/status';

// Moved tickets, and whether their agent has been seen working since: the state at Move can
// still be the stop from before the move, which must not close the tab.
export type Moved = Map<string, boolean>;

// After Move, the agent still has the rest of the finish to do; its tab closes once it stops.
export function tabsToClose(moved: Moved, tabs: readonly TabView[]): { close: string[]; forget: string[] } {
  const close: string[] = [];
  const forget: string[] = [];
  for (const [ticket, seenWorking] of moved) {
    const tab = tabs.find(candidate => candidate.task.ticket === ticket);
    const waiting = tab?.session?.waiting;
    if (tab === undefined) forget.push(ticket);
    else if (waiting === false) moved.set(ticket, true);
    else if (waiting === true && seenWorking) close.push(ticket);
  }
  return { close, forget };
}
