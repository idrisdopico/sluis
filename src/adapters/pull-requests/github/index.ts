import { execFileSync } from 'node:child_process';

import type { CheckResult, PullRequest, PullRequests } from '../../../ports/pull-requests';

const TIMEOUT_MS = 30000;
const FIELDS = 'number,url,state,isDraft,headRefName,headRefOid,body,comments,files,statusCheckRollup';

type Rollup = { __typename?: string; name?: string; context?: string; status?: string; conclusion?: string; state?: string };

type Raw = {
  number?: number;
  url?: string;
  state?: string;
  isDraft?: boolean;
  headRefName?: string;
  headRefOid?: string;
  body?: string;
  comments?: { body?: string }[];
  files?: { path?: string }[];
  statusCheckRollup?: Rollup[];
};

const PASSED = new Set(['SUCCESS', 'NEUTRAL', 'SKIPPED']);

// A cancelled run says nothing about the code: a newer run of the same check replaced it.
function resultOf(entry: Rollup): CheckResult | undefined {
  if (entry.__typename === 'StatusContext') {
    if (entry.state === 'SUCCESS') return 'success';
    if (entry.state === 'PENDING' || entry.state === 'EXPECTED') return 'pending';
    return 'failure';
  }
  if (entry.status !== 'COMPLETED') return 'pending';
  if (entry.conclusion === 'CANCELLED') return undefined;
  return PASSED.has(entry.conclusion ?? '') ? 'success' : 'failure';
}

// GitHub lists a check again for each run; the last one listed is the latest.
function checksOf(rollup: readonly Rollup[]): PullRequest['checks'] {
  const latest = new Map<string, CheckResult>();
  for (const entry of rollup) {
    const name = entry.__typename === 'StatusContext' ? entry.context : entry.name;
    const result = resultOf(entry);
    if (name !== undefined && result !== undefined) latest.set(name, result);
  }
  return [...latest].map(([name, result]) => ({ name, result }));
}

// A video uploaded to GitHub is a bare user-attachments link on its own line (an image is
// wrapped in markdown or <img>), or a link to a video file, or a <video> tag.
const VIDEO = /^\s*<?https:\/\/github\.com\/user-attachments\/assets\/[\w-]+>?\s*$|<video\b|https?:\/\/\S+\.(?:webm|mp4|mov)\b/gim;

export function videoCount(texts: readonly string[]): number {
  return texts.reduce((sum, text) => sum + (text.match(VIDEO)?.length ?? 0), 0);
}

const CHANGESET = /^\.changeset\/(?!README\.md$)[^/]+\.md$/;

const STATE: Record<string, PullRequest['state']> = { OPEN: 'open', MERGED: 'merged', CLOSED: 'closed' };

const PREFERENCE: Record<PullRequest['state'], number> = { open: 0, merged: 1, closed: 2 };

// The ticket's PR is the one whose branch names the ticket: an open one first, then the newest.
export function pullRequestFor(listing: unknown, ticket: string): PullRequest | undefined {
  if (!Array.isArray(listing)) return undefined;
  const key = new RegExp(`(^|[^a-z0-9])${ticket.toLowerCase()}($|[^0-9])`);
  return (listing as Raw[])
    .filter(raw => typeof raw.number === 'number' && key.test((raw.headRefName ?? '').toLowerCase()))
    .map(
      (raw): PullRequest => ({
        number: raw.number ?? 0,
        url: raw.url ?? '',
        state: STATE[raw.state ?? ''] ?? 'closed',
        draft: raw.isDraft === true,
        head: raw.headRefOid ?? '',
        checks: checksOf(raw.statusCheckRollup ?? []),
        changeset: (raw.files ?? []).some(file => CHANGESET.test(file.path ?? '')),
        videos: videoCount([raw.body ?? '', ...(raw.comments ?? []).map(comment => comment.body ?? '')]),
      }),
    )
    .sort((a, b) => PREFERENCE[a.state] - PREFERENCE[b.state] || b.number - a.number)[0];
}

function gh(dir: string, args: string[]): string {
  try {
    return execFileSync('gh', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ETIMEDOUT') throw new Error(`GitHub did not answer within ${TIMEOUT_MS / 1000} seconds.`);
    const stderr = String((error as { stderr?: unknown }).stderr ?? '').trim();
    throw new Error(stderr === '' ? 'gh failed' : stderr.split('\n')[0]);
  }
}

// `dir` is a checkout of the repository the PRs are in; gh reads the repository from it.
export function createGithubPullRequests(dir: string): PullRequests {
  return {
    forTicket: ticket => pullRequestFor(JSON.parse(gh(dir, ['pr', 'list', '--state', 'all', '--search', ticket, '--limit', '10', '--json', FIELDS])), ticket),
    comment: (number, body) => {
      gh(dir, ['pr', 'comment', String(number), '--body', body]);
    },
  };
}
