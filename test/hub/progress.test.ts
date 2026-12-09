import { describe, expect, it } from 'vitest';

import {
  parseSteps,
  readPlanApproval,
  taskStateFrom,
} from '../../src/adapters/flow/plugin/progress';

describe('readPlanApproval', () => {
  it('reads a dated approval from the plan header', () => {
    expect(readPlanApproval('# T\nGrilled: yes · Approved: 2026-12-08 (developer)\n')).toBe(true);
  });

  it('treats "no", a missing line and a missing plan as not approved', () => {
    expect(readPlanApproval('Grilled: yes · Approved: no')).toBe(false);
    expect(readPlanApproval('# T\nno header here')).toBe(false);
    expect(readPlanApproval(undefined)).toBe(false);
  });
});

describe('taskStateFrom', () => {
  const at = (n: number) => ({ at: n });

  it('is new without any steps', () => {
    expect(taskStateFrom('ABC-1', {}, false)).toEqual({
      ticket: 'ABC-1',
      progress: 'new',
      planApproved: false,
    });
  });

  it('is planning while plan steps run without approval, and planned once approved', () => {
    const steps = { plan: { status: 'active', ...at(1) } };

    expect(taskStateFrom('ABC-1', steps, false).progress).toBe('planning');
    expect(taskStateFrom('ABC-1', steps, true).progress).toBe('planned');
  });

  it('follows the build, review and hand-off steps', () => {
    expect(taskStateFrom('ABC-1', { build: { status: 'active' } }, true).progress).toBe('building');
    expect(taskStateFrom('ABC-1', { qa: { status: 'active' } }, true).progress).toBe('reviewing');
    expect(taskStateFrom('ABC-1', { handoff: { status: 'done' } }, true).progress).toBe('ready');
    expect(taskStateFrom('ABC-1', { finish: { status: 'done' } }, true).progress).toBe('done');
  });

  it('surfaces the latest needs: note as the question', () => {
    const steps = {
      build: { status: 'done', note: 'built', ...at(1) },
      qa: { status: 'failed', note: 'needs: which brand?', ...at(2) },
    };

    expect(taskStateFrom('ABC-1', steps, true)).toMatchObject({
      question: 'which brand?',
      updatedAt: 2,
    });
    expect(taskStateFrom('ABC-1', steps, true).failure).toBeUndefined();
  });

  it('asks for a review while the hand-off waits', () => {
    const steps = { handoff: { status: 'active', note: 'waiting for review', ...at(3) } };

    expect(taskStateFrom('ABC-1', steps, true)).toMatchObject({
      progress: 'reviewing',
      question: 'Review the draft PR',
    });
  });

  it('reports a failed step that is not a question as a failure', () => {
    const steps = { qa: { status: 'failed', note: '1 criterion not proven', ...at(4) } };

    expect(taskStateFrom('ABC-1', steps, true).failure).toBe('1 criterion not proven');
  });

  it('counts a plan step marked done as an approved plan', () => {
    expect(taskStateFrom('ABC-1', { plan: { status: 'skipped' } }, false).planApproved).toBe(true);
  });
});

describe('parseSteps', () => {
  it('reads a half-written file as no progress yet', () => {
    expect(parseSteps('{"steps":{"plan":{"sta')).toEqual({});
  });

  it('reads the steps of a progress record and ignores anything else', () => {
    expect(parseSteps('{"steps":{"plan":{"status":"done"}}}')).toEqual({ plan: { status: 'done' } });
    expect(parseSteps('[]')).toEqual({});
    expect(parseSteps(undefined)).toEqual({});
  });
});
