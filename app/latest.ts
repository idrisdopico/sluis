// An answer counts only if nothing changed the thing it describes since the question was asked:
// a look at the focus that started before a switch reports a workspace you already left.
export type Latest = { ask: () => number; isCurrent: (asked: number) => boolean; changed: () => void };

export function latest(): Latest {
  let generation = 0;
  return {
    ask: () => generation,
    isCurrent: asked => asked === generation,
    changed: () => {
      generation += 1;
    },
  };
}
