import type { AskRequest } from '../src/ports/asks';

export type AskShown = {
  request: AskRequest;
  ticket: string;
  title: string;
  state: string;
};

// The oldest request first: the agent that asked first has waited longest. Ids start with
// the time they were made.
export function nextAsk(pending: readonly AskRequest[]): AskRequest | undefined {
  return [...pending].sort((a, b) => a.id.localeCompare(b.id))[0];
}

// The window takes focus when it appears, so a key already on its way to another app lands
// here. No answer counts before the question could have been read.
export const ARM_MS = 800;

export function isArmed(shownAt: number, now: number): boolean {
  return now - shownAt >= ARM_MS;
}
