type Placed = { workspace: string; current: boolean };

export function isCurrent(tab: Placed, here: string | undefined): boolean {
  return here === undefined ? tab.current : tab.workspace === here;
}

