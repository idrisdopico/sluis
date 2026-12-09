import type { OpenStep } from '../src/domains/workspace';

export type StepEvent = Partial<OpenStep>;

type Released = { held: StepEvent[]; show: StepEvent[] };

// Until the tracker has found the ticket, the panel shows the lookup; a ticket that is not
// found never covers the screen. Once it is found, the held steps play first, in order.
export function releaseSteps(held: readonly StepEvent[], event: StepEvent, shown: boolean): Released {
  if (shown) return { held: [], show: [event] };
  if (event.id === 'ticket' && event.state === 'done') return { held: [], show: [...held, event] };
  return { held: [...held, event], show: [] };
}
