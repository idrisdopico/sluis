import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { FlowProvider, FlowStage, FlowTicket } from '../../../ports/flow';

import { parseSteps, readPlanApproval, taskStateFrom } from './progress';

const SKILLS: Record<FlowStage, string> = {
  plan: '/flow:plan',
  ticket: '/flow:ticket',
  build: '/flow:start',
  finish: '/flow:finish',
};

export function ticketFetchError(ticket: string, output: string): Error {
  let reply: { status?: unknown; error?: unknown } = {};
  try {
    reply = JSON.parse(output) as typeof reply;
  } catch {
    return new Error(`Could not load ${ticket} from the tracker.`);
  }
  if (reply.status === 404) return new Error(`${ticket} was not found in the tracker. Check the key.`);
  if (reply.status === 401 || reply.status === 403) {
    return new Error(`The tracker refused access to ${ticket} (HTTP ${String(reply.status)}). Check your token.`);
  }
  return new Error(
    `Could not load ${ticket} from the tracker: ${typeof reply.error === 'string' ? reply.error : 'unknown error'}`,
  );
}

type Options = {
  artifactRoot: string;
  handoffState: string;
  pluginDir?: string;
  mainCheckout?: string;
};

function isTrackerScript(word: string): boolean {
  return word === '$J' || word === '${J}' || path.basename(word) === 'jira.py';
}

function readIfExists(file: string): string | undefined {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
}

function required(value: string | undefined, name: string): string {
  if (value === undefined) throw new Error(`The flow plugin adapter needs '${name}' in the Sluis config.`);
  return value;
}

export function isVideo(attachment: { filename?: string; mimeType?: string }): boolean {
  return (attachment.mimeType ?? '').startsWith('video/') || /\.(webm|mp4|mov)$/i.test(attachment.filename ?? '');
}

const CREATED_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export function createdTicket(command: string, output: string): { ticket: string; url: string } | undefined {
  const words = command.split(/\s+/).map(word => word.replace(/^["']|["']$/g, ''));
  if (!words.some(isTrackerScript) || !words.includes('create')) return undefined;
  // jira.py prints its reply as indented JSON; a line of its own is read too.
  for (const part of [output, ...output.split('\n')]) {
    let reply: unknown;
    try {
      reply = JSON.parse(part.trim());
    } catch {
      continue;
    }
    if (typeof reply !== 'object' || reply === null) continue;
    const { key, url } = reply as Record<string, unknown>;
    if (typeof key === 'string' && CREATED_KEY.test(key)) return { ticket: key, url: typeof url === 'string' ? url : '' };
  }
  return undefined;
}

export function pickWorktree(listing: string, ticket: string): string | undefined {
  const key = new RegExp(`(^|[^a-z0-9])${ticket.toLowerCase()}($|[^0-9])`);
  let dir: string | undefined;
  for (const line of listing.split('\n')) {
    if (line.startsWith('worktree ')) dir = line.slice('worktree '.length);
    if (line.startsWith('branch ') && key.test(line.slice('branch '.length).toLowerCase()) && dir !== undefined) {
      return dir;
    }
  }
  return undefined;
}

const TRACKER_TIMEOUT_MS = 30000;

function worktreeFor(mainCheckout: string, ticket: string): string | undefined {
  const listing = execFileSync('git', ['-C', mainCheckout, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
    timeout: 10000,
  });
  return pickWorktree(listing, ticket);
}

export function createPluginFlow({
  artifactRoot,
  handoffState,
  pluginDir,
  mainCheckout,
}: Options): FlowProvider {
  const artifactDir = (ticket: string) => path.join(artifactRoot, ticket);

  return {
    name: 'plugin',
    startCommand: (stage, ticket) => `${SKILLS[stage]} ${ticket}`,
    readinessCommand: ticket => `${SKILLS.build} ${ticket} check`,
    statusCommand: ticket => `/flow:status ${ticket}`,
    artifactDir,
    handoffTicket: words => {
      const at = words.indexOf('transition');
      if (at === -1 || !words.slice(0, at).some(isTrackerScript)) return undefined;
      const [ticket, ...rest] = words.slice(at + 1);
      const firstFlag = rest.findIndex(word => word.startsWith('-'));
      const state = (firstFlag === -1 ? rest : rest.slice(0, firstFlag)).join(' ');
      return state.toLowerCase() === handoffState.toLowerCase() ? ticket : undefined;
    },
    describeTask: ticket => {
      const dir = artifactDir(ticket);
      const steps = parseSteps(readIfExists(path.join(dir, 'progress.json')));
      const approved = readPlanApproval(readIfExists(path.join(dir, 'plan.md')));
      return taskStateFrom(ticket, steps, approved);
    },
    recentTickets: limit => {
      if (!fs.existsSync(artifactRoot)) return [];
      return fs
        .readdirSync(artifactRoot)
        .filter(name => !name.startsWith('_'))
        .map(name => ({ name, file: path.join(artifactRoot, name, 'progress.json') }))
        .filter(entry => fs.existsSync(entry.file))
        .sort((a, b) => fs.statSync(b.file).mtimeMs - fs.statSync(a.file).mtimeMs)
        .slice(0, limit)
        .map(entry => entry.name);
    },
    fetchTicket: (ticket): FlowTicket => {
      const script = path.join(required(pluginDir, 'flow.pluginDir'), 'scripts', 'jira.py');
      let output: string;
      try {
        output = execFileSync('python3', [script, 'get', ticket], {
          cwd: required(mainCheckout, 'flow.mainCheckout'),
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
          timeout: TRACKER_TIMEOUT_MS,
        });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ETIMEDOUT') {
          throw new Error(`The tracker did not answer within ${TRACKER_TIMEOUT_MS / 1000} seconds. Check your connection, then try again.`);
        }
        const { stdout, stderr } = error as { stdout?: unknown; stderr?: unknown };
        const reply = [stdout, stderr].map(part => String(part ?? '').trim()).find(part => part !== '');
        throw ticketFetchError(ticket, reply ?? '');
      }
      const issue = JSON.parse(output) as {
        key?: string;
        summary?: string;
        url?: string;
        statusCategory?: string;
        status?: string;
        attachments?: { filename?: string; mimeType?: string }[];
      };
      return {
        ticket: issue.key ?? ticket,
        title: issue.summary ?? ticket,
        url: issue.url ?? '',
        closed: issue.statusCategory === 'done',
        ...(typeof issue.status === 'string' ? { status: issue.status } : {}),
        videos: (issue.attachments ?? []).filter(isVideo).length,
      };
    },
    createdTicket,
    workDir: ticket => {
      const checkout = required(mainCheckout, 'flow.mainCheckout');
      return worktreeFor(checkout, ticket) ?? checkout;
    },
  };
}
