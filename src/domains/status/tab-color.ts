// How many task colours there are. The renderer has one CSS colour per index.
export const TAB_COLORS = 8;

// The first colour no open tab has; with all of them taken, the one fewest tabs have.
export function freeColor(used: readonly (number | undefined)[]): number {
  const counts = Array.from({ length: TAB_COLORS }, (_, color) => used.filter(taken => taken === color).length);
  return counts.indexOf(Math.min(...counts));
}

// Tabs keep the colour they were opened with. One saved before colours existed gets the first
// free one, in the order the tabs were opened, so it does not change while its tab stays open.
export function withColors<T extends { color?: number; openedAt: string }>(tabs: readonly T[]): (T & { color: number })[] {
  const used: (number | undefined)[] = tabs.map(tab => tab.color);
  const order = [...tabs.keys()].sort((a, b) => (tabs[a]?.openedAt ?? '').localeCompare(tabs[b]?.openedAt ?? ''));
  for (const index of order) {
    if (used[index] === undefined) used[index] = freeColor(used);
  }
  return tabs.map((tab, index) => ({ ...tab, color: used[index] ?? 0 }));
}
