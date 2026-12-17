export const FLOW_STAGES = ['plan', 'ticket', 'build', 'finish'] as const;

export type FlowStage = (typeof FLOW_STAGES)[number];

export type FlowProgress =
  | 'new'
  | 'planning'
  | 'planned'
  | 'building'
  | 'reviewing'
  | 'ready'
  | 'done';

export type FlowTaskState = {
  ticket: string;
  progress: FlowProgress;
  planApproved: boolean;
  question?: string;
  failure?: string;
  updatedAt?: number;
};

export type FlowTicket = {
  ticket: string;
  title: string;
  url: string;
  closed: boolean;
  // The tracker's state name, e.g. In Review.
  status?: string;
  // Videos attached to the ticket.
  videos?: number;
};

export type FlowProvider = {
  name: string;
  startCommand: (stage: FlowStage, ticket: string) => string;
  readinessCommand: (ticket: string) => string;
  statusCommand: (ticket: string) => string;
  artifactDir: (ticket: string) => string;
  handoffTicket: (words: readonly string[]) => string | undefined;
  describeTask: (ticket: string) => FlowTaskState;
  recentTickets: (limit: number) => string[];
  fetchTicket: (ticket: string) => FlowTicket;
  workDir: (ticket: string) => string;
  // The ticket a tracker command just created, read from what it printed.
  createdTicket: (command: string, output: string) => { ticket: string; url: string } | undefined;
};
