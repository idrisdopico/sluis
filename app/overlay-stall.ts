// An open that was killed writes no last line, so its overlay would stay up for good.
// Longer than the minute the app gives the CLI, so a slow open still ends on its own line.
export const STALL_MS = 90000;

export type RunState = { showing: boolean; ended: boolean; lastEventAt: number };

export function isStalled(run: RunState, now: number): boolean {
  return run.showing && !run.ended && now - run.lastEventAt > STALL_MS;
}
