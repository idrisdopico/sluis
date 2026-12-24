#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

import { GATES, isGate } from '../domains/gate';
import { FLOW_STAGES } from '../ports/flow';
import type { FlowStage } from '../ports/flow';

import { alfredItems, stageBar } from './alfred';
import { loadHubConfig } from './config';
import {
  addSession,
  adoptTicket,
  closeChecks,
  closeTab,
  createHub,
  followFocus,
  goToTab,
  goToWorkspace,
  isCommandCheck,
  isSessionEvent,
  lastAssistantText,
  listTabs,
  openIdeaWithProgress,
  openSessionWithProgress,
  openTabWithProgress,
  recordSessionEvent,
  recordResumeId,
  recordReview,
  refreshChecks,
  openBrowser,
  openPullRequest,
  runCheck,
  sessionContext,
  sessionMarker,
} from './hub';
import type { Hub } from './hub';
import { detailsOption } from './details-option';
import { approvalStore, createFlow } from './setup';

const USAGE = [
  'usage: sluis open <ticket>               open or switch to the ticket\'s tab',
  '       sluis another <ticket> [--details <text>]   another agent terminal in the ticket\'s tab; details go with its first message',
  '       sluis idea <text>                 plan a new ticket from an idea, in a draft tab',
  '       sluis session [text] [--details <text>]     a tab with an agent and no ticket; text is its first message',
  '       sluis go <0-9>                    switch to the tab at that place in the list; 0 is main',
  '       sluis go <workspace>              switch to that workspace, as back and forward do',
  '       sluis tabs [--json | --alfred [query]]',
  '       sluis window <window-id>          focus that window, on whichever workspace it is',
  '       sluis session-context              SessionStart hook: the tab context of $SLUIS_CONTEXT',
  '       sluis session-event <stopped|asked|working>   Stop, Notification, UserPromptSubmit and PostToolUse hooks',
  '       sluis workspace-changed <from> <to>   AeroSpace callback: brings the window you clicked to you',
  '       sluis checks                      read each ticket\'s PR and tracker for what proves it is done',
  '       sluis check <ticket> <e2e|alpha>  comment /e2e or /alpha on the ticket\'s PR',
  '       sluis pr <ticket>                 show the ticket\'s PR in the browser, on its workspace',
  '       sluis browser <workspace>         an empty browser window on that workspace',
  '       sluis close <ticket> [--force]    close the tab and its windows; asks first when work is left',
  '       sluis close <ticket> --check      print what closing would warn about, as JSON',
  `       sluis approve <${GATES.join('|')}> <ticket-or-branch>`,
  `       sluis flow-command <${FLOW_STAGES.join('|')}> <ticket>`,
].join('\n');

function isFlowStage(value: string | undefined): value is FlowStage {
  return FLOW_STAGES.some(stage => stage === value);
}

function approve(gate: string | undefined, subject: string | undefined): number {
  if (!isGate(gate) || !subject) {
    console.error(USAGE);
    return 2;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    console.error('sluis approve only runs in a terminal the developer is typing in.');
    return 1;
  }
  approvalStore.save({ gate, subject, approvedAt: new Date().toISOString() });
  console.log(`Approved '${gate}' for ${subject}.`);
  return 0;
}

function askYesNo(question: string): boolean {
  process.stdout.write(`${question} [y/N] `);
  // stdin can be non-blocking (EAGAIN); the terminal device itself always waits for the answer.
  const terminal = fs.openSync('/dev/tty', 'r');
  try {
    const buffer = Buffer.alloc(16);
    const read = fs.readSync(terminal, buffer, 0, buffer.length, null);
    return /^y(es)?$/i.test(buffer.toString('utf8', 0, read).trim());
  } finally {
    fs.closeSync(terminal);
  }
}

function close(ticket: string, force: boolean): number {
  const hub = createHub(loadHubConfig());
  if (!force) {
    const warnings = closeChecks(hub, ticket);
    const title = hub.tabs.list().find(tab => tab.ticket === ticket)?.title;
    console.log(`Close ${title !== undefined ? `${ticket} (${title})` : ticket} and all its windows?`);
    for (const warning of warnings) console.log(`  - ${warning}`);
    if (!process.stdin.isTTY) {
      console.error('Not closed. Run it in a terminal to answer, or add --force.');
      return 1;
    }
    if (!askYesNo(warnings.length > 0 ? 'Close anyway?' : 'Close it?')) {
      console.log('Not closed.');
      return 1;
    }
  }
  // Closing the tab's windows can close the terminal this runs in; finish the move to main anyway.
  process.on('SIGHUP', () => undefined);
  console.log(closeTab(hub, ticket));
  return 0;
}

function printSessionContext(): number {
  const file = process.env.SLUIS_CONTEXT;
  if (file === undefined || file === '') return 0;
  const context = sessionContext(createHub(loadHubConfig()), file);
  if (context === undefined) return 0;
  const ticket = path.basename(file, '.md');
  const hub = createHub(loadHubConfig());
  fs.writeFileSync(sessionMarker(hub, ticket), new Date().toISOString());
  try {
    const input: unknown = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    recordResumeId(hub, file, typeof input === 'object' && input !== null ? Reflect.get(input, 'session_id') : undefined, sessionNumber(process.env.SLUIS_SESSION));
  } catch {
    // Without the id the tab still works; it only cannot resume this conversation later.
  }
  console.log(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } }),
  );
  return 0;
}

function createdByTool(hub: Hub, input: unknown, response: unknown): { ticket: string; url: string } | undefined {
  const command = typeof input === 'object' && input !== null ? Reflect.get(input, 'command') : undefined;
  const stdout = typeof response === 'object' && response !== null ? Reflect.get(response, 'stdout') : response;
  if (typeof command !== 'string' || typeof stdout !== 'string') return undefined;
  return hub.flow.createdTicket(command, stdout);
}

// Set in a tab's second and later terminals; the first has none.
function sessionNumber(value: string | undefined): number {
  return value !== undefined && /^[1-9]\d*$/.test(value) ? Number(value) : 1;
}

const TRANSCRIPT_TAIL = 2 * 1024 * 1024;

// Newer agents hand the last message to the Stop hook; otherwise it is read from the transcript.
function finalMessage(given: unknown, transcript: unknown): string {
  if (typeof given === 'string' && given !== '') return given;
  if (typeof transcript !== 'string' || !path.isAbsolute(transcript) || !transcript.endsWith('.jsonl')) return '';
  const handle = fs.openSync(transcript, 'r');
  try {
    const size = fs.fstatSync(handle).size;
    const start = Math.max(0, size - TRANSCRIPT_TAIL);
    const buffer = Buffer.alloc(size - start);
    fs.readSync(handle, buffer, 0, buffer.length, start);
    return lastAssistantText(buffer.toString('utf8'));
  } finally {
    fs.closeSync(handle);
  }
}

// A hook must never break the agent's turn, so this stays silent and always succeeds.
function sessionEvent(event: string | undefined): number {
  const file = process.env.SLUIS_CONTEXT;
  if (file === undefined || file === '' || !isSessionEvent(event)) return 0;
  try {
    const input: unknown = JSON.parse(fs.readFileSync(0, 'utf8') || '{}');
    const field = (name: string): unknown => (typeof input === 'object' && input !== null ? Reflect.get(input, name) : undefined);
    const message = field('message');
    const hub = createHub(loadHubConfig());
    // A background agent's tool run counts too: the ticket is worked on after the main agent stopped.
    recordSessionEvent(hub, file, event, typeof message === 'string' ? { message } : {}, sessionNumber(process.env.SLUIS_SESSION));
    recordResumeId(hub, file, field('session_id'), sessionNumber(process.env.SLUIS_SESSION));
    const created = event === 'working' ? createdByTool(hub, field('tool_input'), field('tool_response')) : undefined;
    if (created !== undefined) adoptTicket(hub, file, created);
    if (event === 'stopped') {
      const cwd = field('cwd');
      const commit = typeof cwd === 'string' ? hub.repository.headCommit(cwd) : undefined;
      recordReview(hub, file, finalMessage(field('last_assistant_message'), field('transcript_path')), commit);
    }
  } catch {
    // An unreadable event leaves the last known state.
  }
  return 0;
}

function tabs(mode: string | undefined, query: string | undefined): number {
  const views = listTabs(createHub(loadHubConfig()));
  if (mode === '--json') {
    console.log(JSON.stringify(views, null, 2));
  } else if (mode === '--alfred') {
    console.log(JSON.stringify(alfredItems(views, query ?? '')));
  } else if (views.length === 0) {
    console.log('No tabs yet. Open one with: sluis open <ticket>');
  } else {
    for (const view of views) {
      console.log(`${stageBar(view.task.stageIndex)}  ${view.task.ticket}  ${view.status.padEnd(7)}  ${view.title} · ${view.detail}`);
    }
  }
  return 0;
}

function run(args: string[]): number {
  const [command, first, second] = args;

  if (command === 'approve') return approve(first, second);
  if (command === 'tabs') return tabs(first, second);
  if (command === 'open' && first) {
    console.log(openTabWithProgress(createHub(loadHubConfig()), first.toUpperCase()));
    return 0;
  }
  if (command === 'another' && first) {
    console.log(addSession(createHub(loadHubConfig()), first.toUpperCase(), detailsOption(args).details));
    return 0;
  }
  if (command === 'session') {
    const { rest, details } = detailsOption(args.slice(1));
    console.log(openSessionWithProgress(createHub(loadHubConfig()), rest.join(' '), details));
    return 0;
  }
  if (command === 'idea') {
    console.log(openIdeaWithProgress(createHub(loadHubConfig()), args.slice(1).join(' ')));
    return 0;
  }
  if (command === 'session-context') return printSessionContext();
  if (command === 'session-event') return sessionEvent(first);
  // AeroSpace runs this on every workspace change: it never fails loudly.
  if (command === 'workspace-changed') {
    try {
      followFocus(createHub(loadHubConfig()), first, second);
    } catch {
      // A failed follow leaves you where macOS took you.
    }
    return 0;
  }
  if (command === 'checks') {
    for (const line of refreshChecks(createHub(loadHubConfig()))) console.log(line);
    return 0;
  }
  if (command === 'check' && first && isCommandCheck(second)) {
    console.log(runCheck(createHub(loadHubConfig()), first.toUpperCase(), second));
    return 0;
  }
  if (command === 'pr' && first) {
    console.log(openPullRequest(createHub(loadHubConfig()), first.toUpperCase()));
    return 0;
  }
  if (command === 'browser' && first) {
    console.log(openBrowser(createHub(loadHubConfig()), first));
    return 0;
  }
  if (command === 'window' && first !== undefined && /^\d+$/.test(first)) {
    createHub(loadHubConfig()).windows.focusWindow(first);
    return 0;
  }
  if (command === 'go' && first !== undefined && /^[0-9]$/.test(first)) {
    console.log(goToTab(createHub(loadHubConfig()), Number(first)));
    return 0;
  }
  if (command === 'go' && first !== undefined) {
    console.log(goToWorkspace(createHub(loadHubConfig()), first));
    return 0;
  }
  if (command === 'close' && first && second === '--check') {
    console.log(JSON.stringify(closeChecks(createHub(loadHubConfig()), first.toUpperCase())));
    return 0;
  }
  if (command === 'close' && first) return close(first.toUpperCase(), second === '--force');
  if (command === 'flow-command' && isFlowStage(first) && second) {
    console.log(createFlow().startCommand(first, second));
    return 0;
  }
  console.error(USAGE);
  return 2;
}

function main(args: string[]): number {
  try {
    return run(args);
  } catch (error) {
    console.error(`sluis: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

process.exitCode = main(process.argv.slice(2));
