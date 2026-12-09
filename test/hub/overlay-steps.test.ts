import { describe, expect, it } from 'vitest';

import { releaseSteps, type StepEvent } from '../../app/overlay-steps';

const lookup: StepEvent = { id: 'ticket', label: 'Looking up ABC-1 in the tracker', state: 'active' };
const workspace: StepEvent = { id: 'workspace', label: 'Creating workspace ABC-1', state: 'pending' };
const found: StepEvent = { id: 'ticket', label: 'ABC-1: Smoke test', state: 'done' };

function play(events: readonly StepEvent[]): StepEvent[][] {
  let held: StepEvent[] = [];
  let shown = false;
  return events.map(event => {
    const released = releaseSteps(held, event, shown);
    held = released.held;
    shown ||= released.show.length > 0;
    return released.show;
  });
}

describe('releaseSteps', () => {
  it('shows nothing while the ticket is being looked up', () => {
    expect(play([lookup, workspace])).toEqual([[], []]);
  });

  it('never shows the overlay for a ticket that is not found', () => {
    const notFound: StepEvent = { id: 'ticket', label: 'ABC-1 not found', state: 'skipped' };
    expect(play([lookup, workspace, notFound]).flat()).toEqual([]);
  });

  it('plays the held steps in order once the ticket is found', () => {
    expect(play([lookup, workspace, found])[2]).toEqual([lookup, workspace, found]);
  });

  it('passes every later step straight through', () => {
    const active: StepEvent = { ...workspace, state: 'active' };
    expect(play([lookup, found, active])[2]).toEqual([active]);
  });
});
