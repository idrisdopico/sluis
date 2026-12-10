import type { AskShown } from '../ask-view';
import { timeLeft } from '../ask-view';
import type { SluisBridge } from '../bridge';

function bridge(): SluisBridge {
  const value: unknown = Reflect.get(window, 'sluis');
  if (typeof value !== 'object' || value === null) throw new Error('The Sluis bridge is missing.');
  // Safe: preload.ts exposes exactly a SluisBridge under this name.
  return value as SluisBridge;
}

const sluis = bridge();

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Missing #${id}`);
  return found;
};

let current: AskShown | undefined;
let timer: number | undefined;

function answer(value: 'yes' | 'no'): void {
  if (current === undefined) return;
  const { request, ticket, state } = current;
  current = undefined;
  window.clearInterval(timer);
  document.body.classList.add(value === 'yes' ? 'moved' : 'kept');
  element('eyebrow').textContent = value === 'yes' ? 'Moving · the agent carries on' : 'Not moved · the agent was told you said no';
  element('heading').textContent = value === 'yes' ? `${ticket} goes to ${state}` : `${ticket} stays where it is`;
  element('keys').textContent = 'Closes by itself';
  element('left').textContent = '';
  void sluis.answerAsk(request.id, value);
}

sluis.onAsk(shown => {
  current = shown;
  document.body.className = '';
  element('eyebrow').textContent = 'The agent wants to move the ticket';
  element('heading').textContent = `Move ${shown.ticket} to ${shown.state}?`;
  element('key').textContent = shown.ticket;
  element('title').textContent = shown.title;
  element('detail').textContent = `Asked by the agent in the ${shown.ticket} tab`;
  element('to').textContent = shown.state;
  element('yes').textContent = `Move to ${shown.state}`;
  const tick = (): void => {
    element('left').textContent = `The agent waits for you · ${timeLeft(shown.request.expiresAt, Date.now())} left`;
  };
  tick();
  window.clearInterval(timer);
  timer = window.setInterval(tick, 1000);
  element('yes').focus();
});

element('yes').addEventListener('click', () => answer('yes'));
element('no').addEventListener('click', () => answer('no'));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') answer('no');
  if (event.key === 'Enter' && document.activeElement !== element('no')) {
    event.preventDefault();
    answer('yes');
  }
});
