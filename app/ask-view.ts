import type { AskRequest } from '../src/ports/asks';

export type AskShown = {
  request: AskRequest;
  ticket: string;
  title: string;
  state: string;
};

export function timeLeft(expiresAt: string, now: number): string {
  const seconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

// The oldest request first: the agent that asked first has waited longest.
export function nextAsk(pending: readonly AskRequest[], now: number): AskRequest | undefined {
  return pending
    .filter(request => new Date(request.expiresAt).getTime() > now)
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))[0];
}
