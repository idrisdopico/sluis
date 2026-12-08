export const OPEN_STEPS = ['ticket', 'workspace', 'context', 'agent', 'browser', 'session'] as const;

export type OpenStepId = (typeof OPEN_STEPS)[number];

export type OpenStepState = 'pending' | 'active' | 'done' | 'skipped';

export type OpenStep = {
  id: OpenStepId;
  label: string;
  state: OpenStepState;
  waitFor?: string;
};
