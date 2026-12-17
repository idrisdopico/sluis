import type { CheckResult, PullRequest } from '../../ports/pull-requests';

// What has to be true before a ticket counts as done. A check is only ever passed by evidence:
// GitHub's results on the PR's head commit, the tracker, or a /review-pr report seen by a hook.
export type CheckId = 'ci' | 'review' | 'e2e' | 'alpha' | 'video' | 'tracker';

export type CheckState = 'pass' | 'todo' | 'running' | 'failed';

// `run`: the command that would pass it, when one click can ask for it.
export type DoneCheck = { id: CheckId; label: string; state: CheckState; detail: string; run?: 'e2e' | 'alpha' };

// A /review-pr report, read when the agent's turn ended, and the commit it reviewed.
export type ReviewRun = { commit: string; blocking: number; shouldFix: number; at: string };

export type TrackerFacts = { status: string; done: boolean; videos: number };

export type TicketFacts = { pr?: PullRequest; tracker?: TrackerFacts; review?: ReviewRun };

// The commit statuses the repo's /e2e and /alpha commands set on the PR's head commit.
export const E2E_STATUS = 'e2e (on demand)';
export const ALPHA_STATUS = 'alpha release';

// Checks that only run when someone asks for them are not part of CI being green.
const ON_DEMAND = new Set([E2E_STATUS, ALPHA_STATUS]);

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

function ciCheck(pr: PullRequest | undefined): DoneCheck {
  const base = { id: 'ci' as const, label: 'CI' };
  if (pr === undefined) return { ...base, state: 'todo', detail: 'No PR yet' };
  const checks = pr.checks.filter(check => !ON_DEMAND.has(check.name));
  const failing = checks.filter(check => check.result === 'failure');
  if (failing.length > 0) return { ...base, state: 'failed', detail: `${plural(failing.length, 'check')} failing: ${failing.map(check => check.name).join(', ')}` };
  const running = checks.filter(check => check.result === 'pending').length;
  if (running > 0) return { ...base, state: 'running', detail: `${plural(running, 'check')} running` };
  return { ...base, state: 'pass', detail: `PR #${pr.number} green` };
}

function sameCommit(a: string, b: string): boolean {
  return a !== '' && b !== '' && (a.startsWith(b) || b.startsWith(a));
}

function reviewCheck(review: ReviewRun | undefined, pr: PullRequest | undefined): DoneCheck {
  const base = { id: 'review' as const, label: 'Review' };
  if (review === undefined) return { ...base, state: 'todo', detail: 'Run /review-pr' };
  if (pr !== undefined && !sameCommit(review.commit, pr.head)) return { ...base, state: 'todo', detail: 'Reviewed an older commit: run /review-pr again' };
  if (review.blocking > 0) return { ...base, state: 'failed', detail: `${plural(review.blocking, 'blocking finding')}` };
  return { ...base, state: 'pass', detail: review.shouldFix > 0 ? `No blockers, ${review.shouldFix} to consider` : 'No findings' };
}

const STATE_OF: Record<CheckResult, CheckState> = { success: 'pass', pending: 'running', failure: 'failed' };

// A status set on an older commit is not on the head commit: a push after the run asks for it again.
function commandCheck(id: 'e2e' | 'alpha', status: string, pr: PullRequest | undefined): DoneCheck {
  const base = { id, label: `/${id}` };
  const result = pr?.checks.find(check => check.name === status)?.result;
  if (pr === undefined) return { ...base, state: 'todo', detail: 'No PR yet' };
  const run = pr.state === 'open' ? { run: id } : {};
  if (result === undefined) return { ...base, state: 'todo', detail: `Comment /${id} on PR #${pr.number}`, ...run };
  const words: Record<CheckResult, string> = { success: 'Passed on the last commit', pending: 'Running', failure: 'Failed on the last commit' };
  return { ...base, state: STATE_OF[result], detail: words[result], ...(result === 'failure' ? run : {}) };
}

function videoCheck(pr: PullRequest | undefined, tracker: TrackerFacts | undefined): DoneCheck {
  const base = { id: 'video' as const, label: 'Video' };
  const count = (pr?.videos ?? 0) + (tracker?.videos ?? 0);
  return count > 0 ? { ...base, state: 'pass', detail: plural(count, 'video') } : { ...base, state: 'todo', detail: 'No video proof on the PR or the ticket' };
}

function trackerCheck(tracker: TrackerFacts | undefined, handoffState: string): DoneCheck {
  const base = { id: 'tracker' as const, label: 'Jira' };
  if (tracker === undefined) return { ...base, state: 'todo', detail: 'Not read yet' };
  const handedOff = tracker.done || tracker.status.toLowerCase() === handoffState.toLowerCase();
  return { ...base, state: handedOff ? 'pass' : 'todo', detail: tracker.status };
}

// /alpha only belongs to a PR that releases something.
export function doneChecks({ pr, tracker, review }: TicketFacts, handoffState: string): DoneCheck[] {
  return [
    ciCheck(pr),
    reviewCheck(review, pr),
    commandCheck('e2e', E2E_STATUS, pr),
    ...(pr?.changeset === true ? [commandCheck('alpha', ALPHA_STATUS, pr)] : []),
    videoCheck(pr, tracker),
    trackerCheck(tracker, handoffState),
  ];
}

// The review-pr skill opens its report with this heading and counts each severity in its title.
const REPORT_HEADING = /^#{1,3}\s*PR review\b/im;

function countOf(report: string, severity: RegExp): number {
  const match = new RegExp(`^#{2,4}[^\\n]*${severity.source}[^\\n(]*\\((\\d+)\\)`, 'im').exec(report);
  return match?.[1] !== undefined ? Number(match[1]) : 0;
}

export function reviewReport(text: string): { blocking: number; shouldFix: number } | undefined {
  if (!REPORT_HEADING.test(text)) return undefined;
  return { blocking: countOf(text, /Blocking/), shouldFix: countOf(text, /Should fix/) };
}
