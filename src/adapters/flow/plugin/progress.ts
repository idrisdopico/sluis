import type { FlowProgress, FlowTaskState } from '../../../ports/flow';

type Step = { status?: string; note?: string; at?: number };
type Steps = Record<string, Step | undefined>;

const PLANNING_STEPS = ['plan', 'ticket', 'design', 'spec', 'criteria'];
const BUILD_STEPS = ['start', 'build', 'pr'];

function isDone(step: Step | undefined): boolean {
  return step?.status === 'done' || step?.status === 'skipped';
}

function isStarted(step: Step | undefined): boolean {
  return step?.status !== undefined && step.status !== 'pending';
}

function progressOf(steps: Steps, planApproved: boolean): FlowProgress {
  if (isDone(steps.finish)) return 'done';
  if (steps.handoff?.status === 'done') return 'ready';
  if (steps.handoff?.status === 'active' || isStarted(steps.qa)) return 'reviewing';
  if (BUILD_STEPS.some(name => isStarted(steps[name]))) return 'building';
  if (planApproved) return 'planned';
  if (PLANNING_STEPS.some(name => isStarted(steps[name]))) return 'planning';
  return 'new';
}

function latest(steps: Steps): Step | undefined {
  return Object.values(steps)
    .filter((step): step is Step => step !== undefined)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
}

export function readPlanApproval(planText: string | undefined): boolean {
  if (planText === undefined) return false;
  const line = planText.split('\n').find(text => /Approved:/.test(text));
  return line !== undefined && /Approved:\s*\d{4}-\d{2}-\d{2}/.test(line);
}

export function parseSteps(progressText: string | undefined): Steps {
  if (progressText === undefined) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(progressText);
  } catch {
    // The flow may be halfway through writing the file; read it as no progress yet.
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null) return {};
  const steps = (parsed as { steps?: unknown }).steps;
  return typeof steps === 'object' && steps !== null ? (steps as Steps) : {};
}

export function taskStateFrom(
  ticket: string,
  steps: Steps,
  planApproved: boolean,
): FlowTaskState {
  const last = latest(steps);
  const note = last?.note ?? '';
  const question = /^needs:/i.test(note) ? note.replace(/^needs:\s*/i, '') : undefined;
  const waitingForReview = steps.handoff?.status === 'active';
  const failure =
    last?.status === 'failed' && question === undefined ? note || 'A step failed' : undefined;

  return {
    ticket,
    progress: progressOf(steps, planApproved),
    planApproved: planApproved || isDone(steps.plan),
    ...(question !== undefined ? { question } : {}),
    ...(waitingForReview && question === undefined ? { question: 'Review the draft PR' } : {}),
    ...(failure !== undefined ? { failure } : {}),
    ...(last?.at !== undefined ? { updatedAt: last.at } : {}),
  };
}
