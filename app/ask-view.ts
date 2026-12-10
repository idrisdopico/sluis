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
