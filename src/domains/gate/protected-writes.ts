import os from 'node:os';
import path from 'node:path';

import type { Segment } from './shell';

export const PROTECTED_SUBJECT = 'sluis';

export type Variables = Map<string, string>;

// Commands that only read the files they name. Anything else that names a protected path
// may change it, and needs the developer's approval, like an edit does.
const READ_ONLY = new Set([
  'cat', 'head', 'tail', 'less', 'more', 'ls', 'stat', 'file', 'wc', 'grep', 'egrep', 'fgrep',
  'rg', 'jq', 'diff', 'cmp', 'md5', 'shasum', 'sha256sum', 'du', 'echo', 'printf', 'test',
  '[', 'realpath', 'readlink', 'basename', 'dirname', 'tree', 'pgrep',
]);
const READ_ONLY_GIT = new Set(['status', 'diff', 'log', 'show', 'blame', 'ls-files', 'rev-parse', 'check-ignore', 'grep']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree']);
const RUNNERS = new Set(['node', 'python', 'python3', 'tsx', 'ts-node', 'bun', 'deno', 'ruby', 'perl']);
const INLINE_CODE = new Set(['-e', '-c', '-p', '--eval', '--print', '-pe', '-ne']);
const ASSIGNMENT = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/;

export function isInside(file: string, protectedPath: string): boolean {
  const relative = path.relative(protectedPath, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

// Undefined when the word holds a variable the gate cannot know.
export function expandWord(word: string, variables: Variables): string | undefined {
  let unknown = false;
  const value = word
    .replace(/^~(?=\/|$)/, os.homedir())
    .replace(/\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g, (_match, name: string) => {
      const known = name === 'HOME' ? os.homedir() : variables.get(name);
      if (known === undefined) unknown = true;
      return known ?? '';
    });
  return unknown ? undefined : value;
}

export function assignments(words: readonly string[], variables: Variables): boolean {
  const rest = words[0] === 'export' ? words.slice(1) : words;
  if (rest.length === 0 || !rest.every(word => ASSIGNMENT.test(word))) return false;
  for (const word of rest) {
    const [, name = '', value = ''] = ASSIGNMENT.exec(word) ?? [];
    const expanded = expandWord(value, variables);
    if (expanded === undefined) variables.delete(name);
    else variables.set(name, expanded);
  }
  return true;
}

function protectedFile(
  word: string,
  dir: string,
  variables: Variables,
  protectedPaths: readonly string[],
): string | undefined {
  const equals = word.indexOf('=');
  const candidates = equals === -1 ? [word] : [word, word.slice(equals + 1)];
  for (const candidate of candidates) {
    const expanded = candidate === '' ? undefined : expandWord(candidate, variables);
    if (expanded === undefined) continue;
    const file = path.resolve(dir, expanded);
    if (protectedPaths.some(protectedPath => isInside(file, protectedPath))) return file;
  }
  return undefined;
}

function isReadOnly(words: readonly string[]): boolean {
  const exe = path.basename(words[0] ?? '');
  if (exe === 'sed') return !words.some(word => /^(-[a-zA-Z]*i|--in-place)/.test(word));
  if (exe !== 'git') return READ_ONLY.has(exe);
  let i = 1;
  while (i < words.length && (words[i] ?? '').startsWith('-')) {
    i += GIT_OPTIONS_WITH_VALUE.has(words[i] ?? '') ? 2 : 1;
  }
  return READ_ONLY_GIT.has(words[i] ?? '');
}

function mentions(code: string, protectedPaths: readonly string[]): string | undefined {
  // Code can spell the home folder any way it likes (~, $HOME, process.env.HOME,
  // os.homedir()), so a path under home matches on the part after it.
  const home = os.homedir() + path.sep;
  return protectedPaths.find(protectedPath =>
    code.includes(protectedPath.startsWith(home) ? protectedPath.slice(home.length) : protectedPath),
  );
}

// The arguments a command may write to: a runner's script only runs, its inline code and
// later arguments may write anything.
function writableWords(words: readonly string[], protectedPaths: readonly string[]): {
  words: readonly string[];
  inline?: string;
} {
  const exe = path.basename(words[0] ?? '');
  if (!RUNNERS.has(exe)) return { words: isReadOnly(words) ? [] : words.slice(1) };
  const inlineAt = words.findIndex((word, i) => i > 0 && INLINE_CODE.has(word));
  if (inlineAt !== -1) {
    const found = mentions(words.slice(inlineAt + 1).join(' '), protectedPaths);
    return { words: [], ...(found !== undefined ? { inline: found } : {}) };
  }
  const scriptAt = words.findIndex((word, i) => i > 0 && !word.startsWith('-'));
  return { words: scriptAt === -1 ? [] : words.slice(scriptAt + 1) };
}

export function protectedWrite(
  segment: Segment,
  words: readonly string[],
  dir: string,
  variables: Variables,
  protectedPaths: readonly string[],
): string | undefined {
  for (const redirect of segment.redirects) {
    if (!redirect.write) continue;
    const file = protectedFile(redirect.target, dir, variables, protectedPaths);
    if (file !== undefined) return file;
  }
  const writable = writableWords(words, protectedPaths);
  if (writable.inline !== undefined) return writable.inline;
  for (const word of writable.words) {
    const file = protectedFile(word, dir, variables, protectedPaths);
    if (file !== undefined) return file;
  }
  return undefined;
}
