import os from 'node:os';
import path from 'node:path';

import type { Gate } from './approval';
import { PROTECTED_SUBJECT, assignments, protectedWrite } from './protected-writes';
import type { Variables } from './protected-writes';
import { splitSegments } from './shell';

export type Finding =
  | { kind: 'deny'; reason: string }
  | { kind: 'approval'; gate: Gate; subject: string; action: string };

export type CommandContext = {
  protectedPaths: readonly string[];
  baseBranches: readonly string[];
  directPushRepos: readonly string[];
  topLevel: (dir: string) => string | undefined;
  currentBranch: (dir: string) => string | undefined;
  gitAlias: (dir: string, name: string) => string | undefined;
  handoffTicket: (words: readonly string[]) => string | undefined;
};

const PREFIXES = new Set(['sudo', 'doas', 'command', 'env', 'time', 'nohup', 'exec', 'nice', 'caffeinate', 'xargs']);
const PREFIX_OPTIONS_WITH_VALUE = new Set(['-u', '-g', '-C', '-D', '-h', '-p', '-U', '-r', '-t', '-n', '-I', '-L', '-P', '-s', '-w', '--user', '--group', '--chdir', '--unset']);
const SCRIPT_OPTIONS_WITH_VALUE = new Set(['-t', '-T']);
const REDIRECTING_GIT_ENV = /^GIT_(DIR|WORK_TREE)=/;
const PLAIN_REF = /^[\w./@+-]+$/;
const SHELLS = new Set(['bash', 'sh', 'zsh']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree']);
const PUSH_OPTIONS_WITH_VALUE = new Set([
  '-o',
  '--push-option',
  '--repo',
  '--receive-pack',
  '--exec',
]);
const PUSH_EVERYTHING = new Set(['--all', '--mirror', '--branches']);
const TICKET = /[A-Z][A-Z0-9]+-\d+/;

function deny(reason: string): Finding {
  return { kind: 'deny', reason };
}

function skipOptions(words: readonly string[], start: number, withValue: ReadonlySet<string>): number {
  let i = start;
  while (i < words.length && (words[i] ?? '').startsWith('-')) {
    i += withValue.has(words[i] ?? '') ? 2 : 1;
  }
  return i;
}

// `script [options] file command...` runs a command in a terminal of its own.
function afterScript(words: readonly string[], start: number): number {
  const file = skipOptions(words, start + 1, SCRIPT_OPTIONS_WITH_VALUE);
  return Math.min(file + 1, words.length);
}

function stripPrefixes(words: readonly string[]): string[] {
  let start = 0;
  while (start < words.length) {
    const word = path.basename(words[start] ?? '');
    if (word === 'script') start = afterScript(words, start);
    else if (PREFIXES.has(word)) start = skipOptions(words, start + 1, PREFIX_OPTIONS_WITH_VALUE);
    else if (/^\w+=/.test(words[start] ?? '')) start += 1;
    else break;
  }
  return words.slice(start);
}

function redirectsGit(variables: Variables): boolean {
  return variables.has('GIT_DIR') || variables.has('GIT_WORK_TREE');
}

function segmentVariables(words: readonly string[], variables: Variables): Variables {
  const set = words.filter(word => REDIRECTING_GIT_ENV.test(word));
  if (set.length === 0) return variables;
  return new Map([...variables, ...set.map(word => [word.slice(0, word.indexOf('=')), ''] as const)]);
}

function subjectFor(dir: string, context: CommandContext): string | undefined {
  const branch = context.currentBranch(dir);
  return branch === undefined ? undefined : ticketOrBranch(branch);
}

function needsReady(dir: string, context: CommandContext, action: string): Finding {
  const subject = subjectFor(dir, context);
  if (subject === undefined) {
    return deny(`${action}: cannot tell which branch this is for.`);
  }
  return { kind: 'approval', gate: 'ready', subject, action };
}

function isForce(flag: string): boolean {
  return (
    flag === '--force' ||
    (flag.startsWith('--force-') && flag !== '--force-if-includes') ||
    /^-[a-zA-Z]*f/.test(flag)
  );
}

function splitPushArgs(args: readonly string[]) {
  const flags: string[] = [];
  const positionals: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? '';
    if (PUSH_OPTIONS_WITH_VALUE.has(arg)) i += 1;
    else if (arg.startsWith('-')) flags.push(arg);
    else positionals.push(arg);
  }
  return { flags, refspecs: positionals.slice(1) };
}

function pushTarget(refspec: string, current: string | undefined) {
  const target = refspec.includes(':')
    ? refspec.slice(refspec.indexOf(':') + 1)
    : refspec;
  if (target === 'HEAD' || target === '@') return current;
  if (!PLAIN_REF.test(target)) return undefined;
  return target.replace(/^(refs\/)?heads\//, '');
}

function checkPush(
  args: readonly string[],
  dir: string,
  context: CommandContext,
): Finding[] {
  const { flags, refspecs } = splitPushArgs(args);

  if (flags.some(flag => PUSH_EVERYTHING.has(flag))) {
    return [deny('This pushes every branch, including the base branch.')];
  }

  const current = context.currentBranch(dir);
  const targets =
    refspecs.length > 0
      ? refspecs.map(spec => pushTarget(spec.replace(/^\+/, ''), current))
      : [current];

  if (targets.some(target => target === undefined)) {
    return [deny('Cannot tell which branch this push goes to.')];
  }
  const isForcePush =
    flags.some(isForce) || refspecs.some(spec => spec.startsWith('+'));
  const isDelete =
    flags.includes('--delete') || flags.includes('-d') || refspecs.some(spec => spec.startsWith(':'));

  const base = targets.find(target => context.baseBranches.includes(target ?? ''));
  if (base !== undefined) {
    const repo = context.topLevel(dir);
    const listed = repo !== undefined && context.directPushRepos.includes(repo);
    if (!listed) return [deny(`Pushing to the base branch '${base}' is never allowed.`)];
    if (isForcePush || isDelete) {
      return [deny(`Force-pushing or deleting the base branch '${base}' is never allowed.`)];
    }
  }

  if (!isForcePush) return [];
  return targets.map(target => ({
    kind: 'approval',
    gate: 'forcePush',
    subject: ticketOrBranch(target ?? ''),
    action: `Force-pushing '${target}'`,
  }));
}

function ticketOrBranch(branch: string): string {
  return TICKET.exec(branch)?.[0] ?? branch;
}

function checkGit(
  words: readonly string[],
  dir: string,
  context: CommandContext,
  variables: Variables,
): Finding[] {
  let i = 1;
  let gitDir = dir;
  let otherRepo = false;
  while (i < words.length && (words[i] ?? '').startsWith('-')) {
    const option = words[i] ?? '';
    if (option === '-C') gitDir = path.resolve(gitDir, words[i + 1] ?? '');
    if (/^--(git-dir|work-tree)(=|$)/.test(option)) otherRepo = true;
    if (option === '-c' && /^alias\./i.test(words[i + 1] ?? '')) {
      return [deny('Defining a git alias inside a command is never allowed.')];
    }
    i += GIT_OPTIONS_WITH_VALUE.has(option) ? 2 : 1;
  }
  const subcommand = words[i];
  const args = words.slice(i + 1);

  const alias = subcommand === undefined ? undefined : context.gitAlias(gitDir, subcommand);
  if (alias !== undefined) {
    const expanded = alias.startsWith('!')
      ? `${alias.slice(1)} ${args.join(' ')}`
      : `git ${alias} ${args.join(' ')}`;
    return checkCommand(expanded, gitDir, { ...context, gitAlias: () => undefined }, new Map(variables));
  }

  if (skipsHooks(words, subcommand, args)) {
    return [deny('Skipping git hooks is never allowed.')];
  }
  if (subcommand !== 'push') return [];
  if (otherRepo || redirectsGit(variables)) {
    return [deny('Cannot tell which repository this push is for.')];
  }
  return checkPush(args, gitDir, context);
}

function skipsHooks(
  words: readonly string[],
  subcommand: string | undefined,
  args: readonly string[],
): boolean {
  if (words.some(word => /^core\.hookspath/i.test(word))) return true;
  if (subcommand !== 'commit' && subcommand !== 'push') return false;
  if (args.includes('--no-verify')) return true;
  return subcommand === 'commit' && args.some(arg => /^-[a-zA-Z]*n/.test(arg));
}

function checkGhApi(text: string, dir: string, context: CommandContext): Finding[] {
  if (/pulls\/\d+\/merge|mergePullRequest|enablePullRequestAutoMerge/.test(text)) {
    return [deny('Merging a pull request is never allowed.')];
  }
  if (/markPullRequestReadyForReview|draft=false/.test(text)) {
    return [needsReady(dir, context, 'Marking a pull request ready for review')];
  }
  return [];
}

function checkGh(
  words: readonly string[],
  dir: string,
  context: CommandContext,
): Finding[] {
  const args = words.slice(1);
  const repoAt = args.findIndex(arg => arg === '-R' || arg === '--repo');
  const positionals = args.filter(
    (arg, i) => !arg.startsWith('-') && !(repoAt !== -1 && i === repoAt + 1),
  );
  const [group, action] = positionals;

  if (group === 'alias' && action !== 'list' && /merge|ready/.test(args.join(' '))) {
    return [deny('A gh alias that merges or readies a pull request is never allowed.')];
  }
  if (group === 'api') return checkGhApi(args.join(' '), dir, context);
  if (group !== 'pr') return [];
  if (action === 'merge') return [deny('Merging a pull request is never allowed.')];
  if (action === 'ready' && !args.includes('--undo')) {
    return [needsReady(dir, context, 'Marking a pull request ready for review')];
  }
  if (action === 'create' && !args.includes('--draft') && !args.includes('-d')) {
    return [needsReady(dir, context, 'Opening a pull request that is not a draft')];
  }
  return [];
}

function nestedCommand(words: readonly string[]): string | undefined {
  const exe = path.basename(words[0] ?? '');
  if (exe === 'eval') return words.slice(1).join(' ');
  if (!SHELLS.has(exe)) return undefined;
  const flag = words.findIndex(word => /^-[a-z]*c$/.test(word));
  return flag === -1 ? undefined : words[flag + 1];
}

function changeDir(dir: string | undefined, target: string | undefined) {
  if (dir === undefined || target === undefined) return undefined;
  if (target === '~' || target.startsWith('~/')) {
    return path.join(os.homedir(), target.slice(1));
  }
  if (target.startsWith('~') || target.includes('$') || target === '-') {
    return undefined;
  }
  return path.resolve(dir, target);
}

function checkSegment(
  words: readonly string[],
  dir: string,
  context: CommandContext,
  variables: Variables,
): Finding[] {
  const exe = path.basename(words[0] ?? '');
  const nested = nestedCommand(words);
  if (nested !== undefined) return checkCommand(nested, dir, context, new Map(variables));

  if (words.includes('approve') && words.some(word => /sluis/.test(word))) {
    return [deny('Only the developer approves a gate, in their own terminal.')];
  }

  const ticket = context.handoffTicket(words);
  if (ticket !== undefined) {
    return [
      {
        kind: 'approval',
        gate: 'handoff',
        subject: ticket,
        action: `Handing ${ticket} off for review`,
      },
    ];
  }
  if (exe === 'git') return checkGit(words, dir, context, variables);
  if (exe === 'gh') return checkGh(words, dir, context);
  return [];
}

function protectedFinding(file: string): Finding {
  return {
    kind: 'approval',
    gate: 'protectedEdit',
    subject: PROTECTED_SUBJECT,
    action: `Changing the protected path ${file} from the shell`,
  };
}

export function checkCommand(
  command: string,
  cwd: string,
  context: CommandContext,
  variables: Variables = new Map(),
): Finding[] {
  const findings: Finding[] = [];
  let dir: string | undefined = cwd;

  for (const segment of splitSegments(command)) {
    if (assignments(segment.words, variables)) continue;
    const words = stripPrefixes(segment.words);
    const segmentVars = segmentVariables(segment.words, variables);
    const written = protectedWrite(segment, words, dir ?? cwd, variables, context.protectedPaths);
    if (written !== undefined) findings.push(protectedFinding(written));
    if (words.length === 0) continue;
    if (words[0] === 'cd' || words[0] === 'pushd') {
      dir = changeDir(dir, words.find((word, i) => i > 0 && !word.startsWith('-')));
    } else if (words[0] === 'popd') {
      dir = undefined;
    } else if (dir === undefined) {
      const isPush = path.basename(words[0] ?? '') === 'git' && words.includes('push');
      if (isPush || checkSegment(words, cwd, context, segmentVars).length > 0) {
        findings.push(deny('Cannot tell which folder this command runs in.'));
      }
    } else {
      findings.push(...checkSegment(words, dir, context, segmentVars));
    }
  }
  return findings;
}
