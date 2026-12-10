import { describe, expect, it } from 'vitest';

import { viewTabs } from '../../src/domains/status';
import { nextFlowStage, taskFrom } from '../../src/domains/task';
import type { Task } from '../../src/domains/task';
import { isTicketKey, planOpen, ticketFromPaste } from '../../src/domains/workspace';

function task(progress: Parameters<typeof taskFrom>[0]['progress'], extra = {}): Task {
  return taskFrom({ ticket: 'ABC-1', progress, planApproved: false, ...extra });
}

describe('nextFlowStage', () => {
  it('plans a ticket whose plan is not approved', () => {
    expect(nextFlowStage(task('new'))).toBe('plan');
    expect(nextFlowStage(task('planning'))).toBe('plan');
  });

  it('builds once the plan is approved, and resumes a build or review', () => {
    expect(nextFlowStage(task('planned', { planApproved: true }))).toBe('build');
    expect(nextFlowStage(task('reviewing', { planApproved: true }))).toBe('build');
  });

  it('starts no agent for a ready or finished ticket', () => {
    expect(nextFlowStage(task('ready', { planApproved: true }))).toBeUndefined();
    expect(nextFlowStage(task('done', { planApproved: true }))).toBeUndefined();
  });
});

describe('viewTabs', () => {
  const tab = (ticket: string, extra: Partial<Task>) => ({
    task: { ...task('building', { planApproved: true }), ticket, ...extra },
    title: ticket,
    workspace: ticket,
    windows: [],
    current: false,
  });

  it('puts tabs waiting for the developer first, then failed, working and done', () => {
    const views = viewTabs([
      tab('ABC-4', { stage: 'ready' }),
      tab('ABC-3', {}),
      tab('ABC-2', { failure: 'QA failed' }),
      tab('ABC-1', { question: 'Review the draft PR' }),
    ]);

    expect(views.map(v => [v.task.ticket, v.status])).toEqual([
      ['ABC-1', 'waiting'],
      ['ABC-2', 'failed'],
      ['ABC-3', 'working'],
      ['ABC-4', 'done'],
    ]);
  });

  it('keeps tickets together, then ideas, then sessions, each in status order', () => {
    const views = viewTabs([
      { ...tab('SESSION-1', {}), draft: 'session' as const },
      { ...tab('ABC-2', {}), session: { waiting: false } },
      { ...tab('NEW-1', { question: 'Approve the plan' }), draft: 'idea' as const },
      { ...tab('SESSION-2', {}), draft: 'session' as const, session: { waiting: false } },
      tab('ABC-1', { question: 'Review the draft PR' }),
    ]);

    expect(views.map(v => [v.task.ticket, v.status])).toEqual([
      ['ABC-1', 'waiting'],
      ['ABC-2', 'working'],
      ['NEW-1', 'waiting'],
      ['SESSION-1', 'waiting'],
      ['SESSION-2', 'working'],
    ]);
  });

  it('says what a working tab is doing', () => {
    expect(viewTabs([tab('ABC-1', { stage: 'plan', planApproved: false })])[0]?.detail).toBe('Planning');
    expect(viewTabs([tab('ABC-1', { stage: 'review' })])[0]?.detail).toBe('Proving the criteria');
  });

  it('shows a working tab whose agent stopped as waiting for you', () => {
    const [view] = viewTabs([{ ...tab('ABC-1', {}), session: { waiting: true } }]);
    expect([view?.status, view?.detail]).toEqual(['waiting', 'Claude stopped']);

    const [asked] = viewTabs([{ ...tab('ABC-1', {}), session: { waiting: true, message: 'Claude needs your permission to use Bash' } }]);
    expect(asked?.detail).toBe('Claude needs your permission to use Bash');
  });

  it('keeps the flow\'s own word over a stopped agent', () => {
    const stopped = { waiting: true };
    const views = viewTabs([
      { ...tab('ABC-1', { failure: 'QA failed' }), session: stopped },
      { ...tab('ABC-2', { question: 'Approve the plan' }), session: stopped },
      { ...tab('ABC-3', { stage: 'ready' }), session: stopped },
      { ...tab('ABC-4', {}), session: { waiting: false } },
    ]);
    expect(views.map(v => [v.task.ticket, v.status, v.detail])).toEqual([
      ['ABC-2', 'waiting', 'Approve the plan'],
      ['ABC-1', 'failed', 'QA failed'],
      ['ABC-4', 'working', 'Building'],
      ['ABC-3', 'done', 'PR ready for review'],
    ]);
  });
});

describe('planOpen', () => {
  const request = { dir: '/repo', ticketUrl: 'https://tracker/browse/ABC-1', closed: false };

  it('creates a workspace, a planning agent and the ticket page for an unapproved ticket', () => {
    expect(planOpen({ ...request, task: task('new') })).toEqual({
      workspace: 'ABC-1',
      dir: '/repo',
      agentStage: 'plan',
      browserUrl: 'https://tracker/browse/ABC-1',
    });
  });

  it('starts a builder only when the plan is approved', () => {
    const plan = planOpen({ ...request, task: task('planned', { planApproved: true }) });

    expect(plan).toMatchObject({ agentStage: 'build' });
  });

  it('opens no agent for a ready ticket and no browser without a ticket URL', () => {
    const plan = planOpen({
      ...request,
      ticketUrl: '',
      task: task('ready', { planApproved: true }),
    });

    expect(plan).toEqual({ workspace: 'ABC-1', dir: '/repo' });
  });

  it('asks to reopen, and starts no flow stage, when the tracker or the flow says done', () => {
    expect(planOpen({ ...request, task: task('building', { planApproved: true }), closed: true })).toMatchObject({
      askToReopen: true,
    });
    expect(planOpen({ ...request, task: task('done', { planApproved: true }) })).not.toHaveProperty('agentStage');
    expect(planOpen({ ...request, task: task('done', { planApproved: true }) })).toMatchObject({
      askToReopen: true,
    });
  });
});

describe('isTicketKey', () => {
  it('accepts tracker keys only', () => {
    expect(isTicketKey('ABC-123')).toBe(true);
    expect(isTicketKey('abc-123')).toBe(false);
    expect(isTicketKey('ABC-')).toBe(false);
    expect(isTicketKey('rm -rf')).toBe(false);
  });
});

describe('ticketFromPaste', () => {
  it.each([
    ['ABC-12', 'ABC-12'],
    ['  abc-12\n', 'ABC-12'],
    ['https://tracker.example/browse/ABC-12', 'ABC-12'],
    ['https://tracker.example/secure/RapidBoard.jspa?rapidView=3&selectedIssue=ABC-12', 'ABC-12'],
    ['ABC-12: Promo row', 'ABC-12'],
  ])('finds the key in %s', (text, key) => {
    expect(ticketFromPaste(text)).toBe(key);
  });

  it('finds nothing in text without a key', () => {
    expect(ticketFromPaste('promo row')).toBeUndefined();
  });
});
