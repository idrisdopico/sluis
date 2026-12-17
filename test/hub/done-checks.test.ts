import { describe, expect, it } from 'vitest';

import { doneChecks, provenStatus, reviewReport } from '../../src/domains/status';
import type { DoneCheck, TicketFacts } from '../../src/domains/status';
import type { PullRequest } from '../../src/ports/pull-requests';

const HEAD = 'a'.repeat(40);

function pr(overrides: Partial<PullRequest> = {}): PullRequest {
  return {
    number: 12,
    url: 'https://github.com/o/r/pull/12',
    state: 'open',
    draft: true,
    head: HEAD,
    checks: [{ name: 'checks / format-test-build', result: 'success' }],
    changeset: false,
    videos: 0,
    ...overrides,
  };
}

const REVIEW = { commit: HEAD, blocking: 0, shouldFix: 0, at: '2026-12-17T10:00:00Z' };

const proven: TicketFacts = {
  pr: pr({ videos: 1, checks: [{ name: 'checks / format-test-build', result: 'success' }, { name: 'e2e (on demand)', result: 'success' }] }),
  tracker: { status: 'In Review', done: false, videos: 0 },
  review: REVIEW,
};

const states = (checks: readonly DoneCheck[]) => Object.fromEntries(checks.map(check => [check.id, check.state]));

describe('doneChecks', () => {
  it('passes every check of a ticket with green CI, a fresh review, e2e, a video and the hand-off state', () => {
    expect(states(doneChecks(proven, 'In Review'))).toEqual({ ci: 'pass', review: 'pass', e2e: 'pass', video: 'pass', tracker: 'pass' });
  });

  it('asks for /alpha only when the PR adds a changeset', () => {
    expect(doneChecks(proven, 'In Review').map(check => check.id)).not.toContain('alpha');
    const releasing = doneChecks({ ...proven, pr: pr({ ...proven.pr, changeset: true }) }, 'In Review');
    expect(releasing.find(check => check.id === 'alpha')).toMatchObject({ state: 'todo', run: 'alpha' });
  });

  it('asks for /e2e again once the status is not on the head commit', () => {
    const pushed = pr({ checks: [{ name: 'checks / format-test-build', result: 'success' }] });
    expect(doneChecks({ ...proven, pr: pushed }, 'In Review').find(check => check.id === 'e2e')).toEqual({
      id: 'e2e',
      label: '/e2e',
      state: 'todo',
      detail: 'Comment /e2e on PR #12',
      run: 'e2e',
    });
  });

  it('offers no command on a PR that is not open', () => {
    const merged = doneChecks({ ...proven, pr: pr({ state: 'merged', checks: [] }) }, 'In Review');
    expect(merged.find(check => check.id === 'e2e')?.run).toBeUndefined();
  });

  it('does not count the on-demand statuses as CI, and reports failing and running checks', () => {
    const failingE2e = pr({ checks: [{ name: 'lint', result: 'success' }, { name: 'e2e (on demand)', result: 'failure' }] });
    expect(states(doneChecks({ ...proven, pr: failingE2e }, 'In Review'))).toMatchObject({ ci: 'pass', e2e: 'failed' });
    const running = pr({ checks: [{ name: 'lint', result: 'pending' }] });
    expect(doneChecks({ pr: running }, 'In Review')[0]).toMatchObject({ state: 'running', detail: '1 check running' });
    const failing = pr({ checks: [{ name: 'lint', result: 'failure' }] });
    expect(doneChecks({ pr: failing }, 'In Review')[0]).toMatchObject({ state: 'failed', detail: '1 check failing: lint' });
  });

  it('asks for the review again when it saw an older commit, and fails it on blockers', () => {
    const older = { ...proven, review: { ...REVIEW, commit: 'b'.repeat(40) } };
    expect(doneChecks(older, 'In Review').find(check => check.id === 'review')?.state).toBe('todo');
    const blocked = { ...proven, review: { ...REVIEW, blocking: 2 } };
    expect(doneChecks(blocked, 'In Review').find(check => check.id === 'review')).toMatchObject({ state: 'failed', detail: '2 blocking findings' });
  });

  it('takes a video attached to the ticket as proof too', () => {
    const facts = { ...proven, pr: pr({ ...proven.pr, videos: 0 }), tracker: { status: 'In Review', done: false, videos: 2 } };
    expect(doneChecks(facts, 'In Review').find(check => check.id === 'video')).toMatchObject({ state: 'pass', detail: '2 videos' });
  });

  it('needs the ticket in the hand-off state or done', () => {
    const inProgress = { ...proven, tracker: { status: 'In Progress', done: false, videos: 0 } };
    expect(doneChecks(inProgress, 'In Review').find(check => check.id === 'tracker')).toMatchObject({ state: 'todo', detail: 'In Progress' });
    const closed = { ...proven, tracker: { status: 'Closed', done: true, videos: 0 } };
    expect(doneChecks(closed, 'In Review').find(check => check.id === 'tracker')?.state).toBe('pass');
  });
});

describe('provenStatus', () => {
  const done = { status: 'done' as const, detail: 'PR ready for review' };

  it('keeps a ticket the flow calls done waiting for you until every check passed', () => {
    const checks = doneChecks({ ...proven, pr: pr({ videos: 0 }) }, 'In Review');
    expect(provenStatus(done, checks)).toEqual({ status: 'waiting', detail: 'Not done yet: /e2e, Video' });
  });

  it('is done once every check passed', () => {
    expect(provenStatus(done, doneChecks(proven, 'In Review'))).toEqual({ status: 'done', detail: 'PR ready for review · every check passed' });
  });

  it('fails on a failed check, and works while one is still running', () => {
    const failed = doneChecks({ ...proven, pr: pr({ ...proven.pr, checks: [{ name: 'lint', result: 'failure' }] }) }, 'In Review');
    expect(provenStatus(done, failed).status).toBe('failed');
    const running = doneChecks({ ...proven, pr: pr({ ...proven.pr, checks: [{ name: 'e2e (on demand)', result: 'pending' }] }) }, 'In Review');
    expect(provenStatus(done, running)).toEqual({ status: 'working', detail: 'Waiting on /e2e' });
  });

  it('leaves a ticket still being built alone', () => {
    const working = { status: 'working' as const, detail: 'Building' };
    expect(provenStatus(working, doneChecks({}, 'In Review'))).toBe(working);
  });
});

describe('reviewReport', () => {
  const report = [
    '## PR review: feat/GAMES-1-promo',
    '',
    '**Verdict:** Not ready — blockers below',
    '',
    '### 🔴 Blocking (2)',
    '1. **Missing changeset** — `x.ts:1`',
    '',
    '### 🟡 Should fix (3)',
    '### 🔵 Nits (1)',
  ].join('\n');

  it('reads the counts from the review-pr report headings', () => {
    expect(reviewReport(report)).toEqual({ blocking: 2, shouldFix: 3 });
  });

  it('reads a clean review without severity sections as no findings', () => {
    expect(reviewReport('## PR review: fix/GAMES-2\n\nThis is solid.')).toEqual({ blocking: 0, shouldFix: 0 });
  });

  it('ignores a message that is not a review report', () => {
    expect(reviewReport('Blocking (2) issues are left in the PR')).toBeUndefined();
  });
});
