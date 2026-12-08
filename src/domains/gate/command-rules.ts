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
  handoffTicket: (words: readonly string[]) => string | undefined;
};

const PREFIXES = new Set(['sudo', 'command', 'env', 'time', 'nohup', 'exec']);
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

function stripPrefixes(words: readonly string[]): string[] {
  let start = 0;
  while (start < words.length) {
    const word = words[start] ?? '';
    if (!PREFIXES.has(word) && !/^\w+=/.test(word)) break;
    start += 1;
  }
  return words.slice(start);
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
    flag.startsWith('--force-') ||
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
  return target.replace(/^refs\/heads\//, '');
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
): Finding[] {
  let i = 1;
  let gitDir = dir;
  while (i < words.length && (words[i] ?? '').startsWith('-')) {
    const option = words[i] ?? '';
    if (option === '-C') gitDir = path.resolve(gitDir, words[i + 1] ?? '');
    i += GIT_OPTIONS_WITH_VALUE.has(option) ? 2 : 1;
  }
  const subcommand = words[i];
  const args = words.slice(i + 1);
  if (skipsHooks(words, subcommand, args)) {
    return [deny('Skipping git hooks is never allowed.')];
  }
  return subcommand === 'push' ? checkPush(args, gitDir, context) : [];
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
  const [group, action] = args.filter(arg => !arg.startsWith('-'));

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
  if (exe === 'git') return checkGit(words, dir, context);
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
    const written = protectedWrite(segment, words, dir ?? cwd, variables, context.protectedPaths);
    if (written !== undefined) findings.push(protectedFinding(written));
    if (words.length === 0) continue;
    if (words[0] === 'cd') {
      dir = changeDir(dir, words[1]);
    } else if (dir === undefined) {
      const isPush = path.basename(words[0] ?? '') === 'git' && words.includes('push');
      if (isPush || checkSegment(words, cwd, context, variables).length > 0) {
        findings.push(deny('Cannot tell which folder this command runs in.'));
      }
    } else {
      findings.push(...checkSegment(words, dir, context, variables));
    }
  }
  return findings;
}
