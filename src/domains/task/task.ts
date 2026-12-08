import type { FlowStage, FlowTaskState } from '../../ports/flow';

export const STAGES = ['plan', 'build', 'review', 'ready'] as const;

export type Stage = (typeof STAGES)[number];

export type Task = {
  ticket: string;
  stage: Stage;
  stageIndex: number;
  planApproved: boolean;
  finished: boolean;
  question?: string;
  failure?: string;
  updatedAt?: number;
};

const STAGE_OF: Record<FlowTaskState['progress'], Stage> = {
  new: 'plan',
  planning: 'plan',
  planned: 'build',
  building: 'build',
  reviewing: 'review',
  ready: 'ready',
  done: 'ready',
};

export function taskFrom(state: FlowTaskState): Task {
  const stage = STAGE_OF[state.progress];
  return {
    ticket: state.ticket,
    stage,
    stageIndex: STAGES.indexOf(stage),
    planApproved: state.planApproved,
    finished: state.progress === 'done',
    ...(state.question !== undefined ? { question: state.question } : {}),
    ...(state.failure !== undefined ? { failure: state.failure } : {}),
    ...(state.updatedAt !== undefined ? { updatedAt: state.updatedAt } : {}),
  };
}

export function nextFlowStage(task: Task): FlowStage | undefined {
  if (task.finished || task.stage === 'ready') return undefined;
  return task.planApproved ? 'build' : 'plan';
}
