export type Yield = { hidden: boolean; atEdgeSince?: number };

export const DWELL_MS = 500;
export const RETURN_PX = 60;

// The bar covers the system menu bar, which macOS slides in when the pointer rests on the top
// edge. Resting there hides the bar, so the menu bar can be used; moving well below it brings
// the bar back. A quick touch of the edge on the way to a tab does not hide it.
// `y` is the pointer's distance from the top of the bar's screen; undefined on another screen.
export function barYield(before: Yield, y: number | undefined, now: number): Yield {
  if (before.hidden) return y === undefined || y > RETURN_PX ? { hidden: false } : before;
  if (y === undefined || y > 0) return { hidden: false };
  const atEdgeSince = before.atEdgeSince ?? now;
  return now - atEdgeSince >= DWELL_MS ? { hidden: true } : { hidden: false, atEdgeSince };
}
