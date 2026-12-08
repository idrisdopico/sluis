import type { OpenStep, OpenStepState } from '../../src/domains/workspace';

import type { SluisBridge } from '../bridge';

const STATE_TEXT: Record<OpenStepState, string> = {
  pending: 'waiting',
  active: 'in progress',
  done: 'done',
  skipped: 'skipped',
};

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const heading = document.getElementById('heading') as HTMLHeadingElement;
const list = document.getElementById('steps') as HTMLOListElement;
const rows = new Map<string, HTMLLIElement>();

function show(step: OpenStep): void {
  let row = rows.get(step.id);
  if (row === undefined) {
    row = document.createElement('li');
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'label';
    row.append(mark, label);
    rows.set(step.id, row);
    list.append(row);
  }
  row.dataset.state = step.state;
  const label = row.querySelector('.label');
  if (label !== null) label.textContent = step.label;
  row.setAttribute('aria-label', `${step.label}, ${STATE_TEXT[step.state]}`);
}

bridge().onOpenProgress(event => {
  if (event.type === 'start') heading.textContent = `Opening ${event.ticket}`;
  else if (event.type === 'step') show(event.step);
  else document.body.classList.add('leaving');
});
