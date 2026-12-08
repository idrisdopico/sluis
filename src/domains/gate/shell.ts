const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')', '{', '}', '`']);

type State = {
  segments: string[][];
  words: string[];
  word: string;
  hasWord: boolean;
};

function endWord(state: State): void {
  if (state.hasWord) state.words.push(state.word);
  state.word = '';
  state.hasWord = false;
}

function endSegment(state: State): void {
  endWord(state);
  if (state.words.length > 0) state.segments.push(state.words);
  state.words = [];
}

function readQuoted(command: string, start: number, quote: string, state: State): number {
  let i = start;
  while (i < command.length && command[i] !== quote) {
    if (quote === '"' && command[i] === '\\' && i + 1 < command.length) i += 1;
    state.word += command[i];
    i += 1;
  }
  state.hasWord = true;
  return i;
}

function skipComment(command: string, start: number): number {
  let i = start;
  while (i < command.length && command[i] !== '\n') i += 1;
  return i - 1;
}

function substitutions(command: string): string[] {
  const inner = [...command.matchAll(/\$\(([^()]*)\)/g)].map(m => m[1] ?? '');
  const backticks = [...command.matchAll(/`([^`]*)`/g)].map(m => m[1] ?? '');
  return [...inner, ...backticks];
}

function splitTopLevel(command: string): string[][] {
  const state: State = { segments: [], words: [], word: '', hasWord: false };

  for (let i = 0; i < command.length; i += 1) {
    const char = command[i] ?? '';
    if (char === "'" || char === '"') {
      i = readQuoted(command, i + 1, char, state);
    } else if (char === '\\' && i + 1 < command.length) {
      i += 1;
      state.word += command[i];
      state.hasWord = true;
    } else if (char === '#' && !state.hasWord) {
      i = skipComment(command, i);
    } else if (SEPARATORS.has(char)) {
      endSegment(state);
    } else if (char === ' ' || char === '\t') {
      endWord(state);
    } else {
      state.word += char;
      state.hasWord = true;
    }
  }
  endSegment(state);
  return state.segments;
}

export function splitCommand(command: string): string[][] {
  return [
    ...splitTopLevel(command),
    ...substitutions(command).flatMap(inner => splitTopLevel(inner)),
  ];
}
