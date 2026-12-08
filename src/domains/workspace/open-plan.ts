import type { FlowStage } from '../../ports/flow';
import { nextFlowStage } from '../task';
import type { Task } from '../task';

export type Workspace = {
  ticket: string;
  name: string;
};

export type OpenRequest = {
  task: Task;
  existingWorkspace?: string;
  dir: string;
  ticketUrl: string;
  closed: boolean;
};

export type OpenPlan =
  | { kind: 'switch'; workspace: string }
  | {
      kind: 'create';
      workspace: string;
      dir: string;
      agentStage?: FlowStage;
      askToReopen?: true;
      browserUrl?: string;
    };

export const MAIN_WORKSPACE = 'main';

const TICKET_KEY = /^[A-Z][A-Z0-9]+-\d+$/;

export function isTicketKey(value: string): boolean {
  return TICKET_KEY.test(value);
}

export function workspaceName(ticket: string): string {
  return ticket;
}

export function planOpen({ task, existingWorkspace, dir, ticketUrl, closed }: OpenRequest): OpenPlan {
  if (existingWorkspace !== undefined) return { kind: 'switch', workspace: existingWorkspace };

  const askToReopen = closed || task.finished;
  const agentStage = askToReopen ? undefined : nextFlowStage(task);
  return {
    kind: 'create',
    workspace: workspaceName(task.ticket),
    dir,
    ...(askToReopen ? { askToReopen: true as const } : {}),
    ...(agentStage !== undefined ? { agentStage } : {}),
    ...(ticketUrl !== '' ? { browserUrl: ticketUrl } : {}),
  };
}
