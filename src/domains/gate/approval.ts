export const GATES = [
  'ticketWrite',
  'criteriaChange',
  'ready',
  'handoff',
  'protectedEdit',
  'forcePush',
] as const;

export type Gate = (typeof GATES)[number];

export type Approval = {
  gate: Gate;
  subject: string;
  approvedAt: string;
};

const MINUTE = 60_000;

const LIFETIME_MS: Record<Gate, number> = {
  ticketWrite: 60 * MINUTE,
  criteriaChange: 60 * MINUTE,
  ready: 60 * MINUTE,
  handoff: 60 * MINUTE,
  protectedEdit: 30 * MINUTE,
  forcePush: 15 * MINUTE,
};

const REUSABLE: readonly Gate[] = ['protectedEdit'];

export function isGate(value: string | undefined): value is Gate {
  return GATES.some(gate => gate === value);
}

export function isFresh(approval: Approval, now: Date): boolean {
  const age = now.getTime() - new Date(approval.approvedAt).getTime();
  return age >= 0 && age <= LIFETIME_MS[approval.gate];
}

export function isSingleUse(gate: Gate): boolean {
  return !REUSABLE.includes(gate);
}
