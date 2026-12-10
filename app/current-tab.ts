type Placed = { workspace: string; current: boolean };

export function isCurrent(tab: Placed, here: string | undefined): boolean {
  return here === undefined ? tab.current : tab.workspace === here;
}

export function startRow(rows: ({ kind: 'tab'; tab: Placed } | { kind: string })[], here: string | undefined): number {
  const index = rows.findIndex(row => 'tab' in row && isCurrent(row.tab, here));
  return Math.max(index, 0);
}
