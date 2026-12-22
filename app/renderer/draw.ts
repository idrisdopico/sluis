import type { DoneCheck, TabView } from '../../src/domains/status';

const STAGES = ['Plan', 'Build', 'Review', 'Ready'];

export function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function stageBar(index: number): HTMLElement {
  const bar = element('span', 'stages');
  bar.setAttribute('aria-label', `Stage ${STAGES[index] ?? ''}`);
  STAGES.forEach((_, i) => bar.append(element('i', i <= index ? 'on' : '')));
  return bar;
}

export const SVG = 'http://www.w3.org/2000/svg';

// 16 by 16, drawn with the text colour: a check's shape says which check, its colour how it stands.
const ICON: Record<DoneCheck['id'] | 'pr' | 'agent', string[]> = {
  ci: ['M13 6.5A5 5 0 0 0 3.6 5', 'M3 9.5A5 5 0 0 0 12.4 11', 'M3.5 2.5V5H6', 'M12.5 13.5V11H10'],
  review: ['M1.5 8C3 5 5.3 3.5 8 3.5S13 5 14.5 8C13 11 10.7 12.5 8 12.5S3 11 1.5 8Z', 'M8 6.2A1.8 1.8 0 1 1 8 9.8A1.8 1.8 0 1 1 8 6.2Z'],
  e2e: ['M5.5 3.5L12 8L5.5 12.5Z'],
  alpha: ['M6 2.5H10', 'M7 2.5V6.5L3.4 12.3A1 1 0 0 0 4.3 13.5H11.7A1 1 0 0 0 12.6 12.3L9 6.5V2.5', 'M5 10H11'],
  video: ['M2 4.5H10V11.5H2Z', 'M10 7L14 5V11L10 9'],
  tracker: ['M2 4.5H14V7A1 1 0 0 0 14 9V11.5H2V9A1 1 0 0 0 2 7Z', 'M10 4.5V11.5'],
  pr: ['M4.5 4V12', 'M4.5 2.5A1.5 1.5 0 1 1 4.5 5.5A1.5 1.5 0 1 1 4.5 2.5Z', 'M4.5 10.5A1.5 1.5 0 1 1 4.5 13.5A1.5 1.5 0 1 1 4.5 10.5Z', 'M11.5 10.5A1.5 1.5 0 1 1 11.5 13.5A1.5 1.5 0 1 1 11.5 10.5Z', 'M11.5 10.5V6.5A2 2 0 0 0 9.5 4.5H7.5', 'M9 3L7.5 4.5L9 6'],
  agent: ['M2 3.5H14V12.5H2Z', 'M4.5 6.5L6.5 8L4.5 9.5', 'M8 9.5H11'],
};

export function icon(name: keyof typeof ICON): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICON[name]) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

const STATE_WORD: Record<DoneCheck['state'], string> = { pass: 'done', todo: 'to do', running: 'running', failed: 'failed' };

// What proves the ticket is done, one icon each. One the developer can ask for with a click is a button.
export function checkChips(ticket: string, checks: readonly DoneCheck[]): HTMLElement {
  const chips = element('div', 'checks');
  for (const check of checks) {
    const chip = element(check.run !== undefined ? 'button' : 'span', 'check');
    chip.dataset.state = check.state;
    const label = `${check.label}, ${STATE_WORD[check.state]}: ${check.detail}`;
    chip.title = check.run !== undefined ? `${label}. Click to comment /${check.run} on the PR.` : label;
    chip.setAttribute('aria-label', label);
    if (check.run === undefined) chip.setAttribute('role', 'img');
    chip.append(icon(check.id));
    if (check.run !== undefined && chip instanceof HTMLButtonElement) {
      chip.type = 'button';
      chip.dataset.run = check.run;
      chip.dataset.ticket = ticket;
    }
    chips.append(chip);
  }
  return chips;
}

function jumpButton(kind: 'pr' | 'agent', text: string, title: string, data: Record<string, string>): HTMLButtonElement {
  const button = element('button', 'jump');
  button.append(icon(kind), element('span', '', text));
  button.type = 'button';
  button.title = title;
  Object.assign(button.dataset, data);
  return button;
}

// Straight to what the tab is about: its PR in the browser, its agent's terminal.
export function jumpButtons(tab: TabView): HTMLElement {
  const jumps = element('div', 'jumps');
  const ticket = tab.task.ticket;
  if (tab.pullRequest !== undefined) jumps.append(jumpButton('pr', `#${tab.pullRequest}`, 'Show the PR in the browser (⌘P)', { pr: ticket }));
  const sessions = tab.sessions ?? [{ number: 1, ...(tab.terminalId !== undefined ? { windowId: tab.terminalId } : {}) }];
  for (const { number, windowId } of sessions) {
    const label = sessions.length > 1 ? `Agent ${number}` : 'Agent';
    jumps.append(jumpButton('agent', label, number === 1 ? "Go to the agent's terminal (⌘T)" : `Go to agent ${number}'s terminal`, windowId !== undefined ? { window: windowId } : { open: ticket }));
  }
  return jumps;
}
