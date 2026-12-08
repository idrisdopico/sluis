const SEPARATORS = new Set([';', '&', '|', '\n', '(', ')', '{', '}', '`']);
const TARGET_END = /[\s;&|()<>`]/;

export type Redirect = { write: boolean; target: string };

export type Segment = { words: string[]; redirects: Redirect[] };

type State = {
  segments: Segment[];
  words: string[];
  redirects: Redirect[];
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
  if (state.words.length > 0 || state.redirects.length > 0) {
    state.segments.push({ words: state.words, redirects: state.redirects });
  }
  state.words = [];
  state.redirects = [];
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

// A redirect is never a word of the command: `git push origin 2>&1` pushes the current
// branch, not a branch called `2>&1`. Its target is kept apart, for the protected-path check.
function readRedirect(command: string, start: number, state: State): number {
  if (/^\d+$/.test(state.word)) {
    state.word = '';
    state.hasWord = false;
  } else {
    endWord(state);
  }
  let i = start;
  const write = command[i] === '>';
  i += 1;
  if (command[i] === '>' || command[i] === '<' || command[i] === '|') i += 1;
  if (command[i] === '&') i += 1;
  while (command[i] === ' ' || command[i] === '\t') i += 1;

  let target = '';
  while (i < command.length && !TARGET_END.test(command[i] ?? '')) {
    const char = command[i] ?? '';
    if (char === "'" || char === '"') {
      const end = command.indexOf(char, i + 1);
      target += command.slice(i + 1, end === -1 ? undefined : end);
      i = end === -1 ? command.length : end + 1;
    } else {
      target += char;
      i += 1;
    }
  }
  if (target !== '' && !/^(\d+|-)$/.test(target)) state.redirects.push({ write, target });
  return i - 1;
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

function splitTopLevel(command: string): Segment[] {
  const state: State = { segments: [], words: [], redirects: [], word: '', hasWord: false };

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
    } else if (char === '>' || char === '<') {
      i = readRedirect(command, i, state);
    } else if (char === '&' && command[i + 1] === '>') {
      i = readRedirect(command, i + 1, state);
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

const HEREDOC = /<<(-?)[ \t]*(['"]?)([\w.-]+)\2/g;

// A heredoc body is input, not commands. With a quoted delimiter bash runs nothing in it;
// with a bare one it still runs `$(...)` and backticks, so those are kept.
function withoutHeredocs(command: string): { command: string; runs: string[] } {
  const runs: string[] = [];
  let rest = command;
  let searchFrom = 0;
  for (;;) {
    HEREDOC.lastIndex = searchFrom;
    const match = HEREDOC.exec(rest);
    if (match === null || rest[match.index + 2] === '<') break;
    const bodyStart = rest.indexOf('\n', match.index);
    if (bodyStart === -1) break;
    const [, dash, quote, delimiter] = match;
    const lines = rest.slice(bodyStart + 1).split('\n');
    const end = lines.findIndex(line => (dash === '-' ? line.replace(/^\t+/, '') : line) === delimiter);
    const body = (end === -1 ? lines : lines.slice(0, end)).join('\n');
    if (quote === '') runs.push(...substitutions(body));
    const after = end === -1 ? '' : lines.slice(end + 1).join('\n');
    rest = `${rest.slice(0, bodyStart + 1)}${after}`;
    searchFrom = match.index + match[0].length;
  }
  return { command: rest, runs };
}

export function splitSegments(command: string): Segment[] {
  const { command: shell, runs } = withoutHeredocs(command);
  return [
    ...splitTopLevel(shell),
    ...[...substitutions(shell), ...runs].flatMap(inner => splitTopLevel(inner)),
  ];
}

export function splitCommand(command: string): string[][] {
  return splitSegments(command)
    .map(segment => segment.words)
    .filter(words => words.length > 0);
}
