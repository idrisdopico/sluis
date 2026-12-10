import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createFileApprovalStore } from '../adapters/approvals/file';
import { createFileAsks } from '../adapters/asks/file';
import { createPluginFlow } from '../adapters/flow/plugin';
import { createGitRepository } from '../adapters/repository/git';
import { isGate } from '../domains/gate';
import type { Approval, AskOutcome, Gate, GateContext } from '../domains/gate';
import type { AskChannel } from '../ports/asks';
import type { FlowProvider } from '../ports/flow';

const home = path.join(os.homedir(), '.sluis');
const approvalsDir = path.join(home, 'approvals');
export const asksDir = path.join(home, 'asks');

// The hook's own timeout in ~/.claude/settings.json must stay above this wait.
export const ASK_WAIT_MS = 5 * 60_000;
const ASK_POLL_MS = 250;

export function askInApp(
  asks: AskChannel,
  { gate, subject, action }: { gate: Gate; subject: string; action: string },
  waitMs = ASK_WAIT_MS,
): AskOutcome | undefined {
  if (!asks.listening()) return undefined;
  const id = `${Date.now()}-${process.pid}`;
  const deadline = Date.now() + waitMs;
  asks.post({ id, gate, subject, action, expiresAt: new Date(deadline).toISOString() });
  try {
    while (Date.now() < deadline) {
      const answer = asks.answerOf(id);
      if (answer !== undefined) return answer;
      if (!asks.listening()) return 'timeout';
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ASK_POLL_MS);
    }
    return asks.answerOf(id) ?? 'timeout';
  } finally {
    asks.withdraw(id);
  }
}

const PROTECTED_IN_REPO = [
  'src/domains/gate',
  'test/gate',
  'test/architecture.test.ts',
  'architecture.js',
  'eslint.config.js',
  'dist',
  'src/cli/setup.ts',
  'src/cli/hook.ts',
  '.githooks',
];

function repoRoot(start: string): string | undefined {
  let dir = start;
  while (dir !== path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'architecture.js'))) return dir;
    dir = path.dirname(dir);
  }
  return undefined;
}

export function createFlow(): FlowProvider {
  return createPluginFlow({
    artifactRoot: process.env.SLUIS_ARTIFACT_ROOT ?? path.join(home, 'artifacts'),
    handoffState: process.env.SLUIS_HANDOFF_STATE ?? 'In Review',
  });
}

export const approvalStore = createFileApprovalStore(approvalsDir);

function expandHome(value: string): string {
  return value.replace(/^~(?=$|\/)/, os.homedir());
}

// The developer's exceptions to the gate. Lives in the protected ~/.sluis folder so an agent
// cannot add one, and keeps local paths out of this repo.
function gateConfig(): { directPushRepos?: unknown; withoutApproval?: unknown } {
  const file = path.join(home, 'gate.json');
  try {
    return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as object) : {};
  } catch {
    return {};
  }
}

// Approval gates that pass without an approval, such as `handoff`.
function withoutApproval(): Gate[] {
  const { withoutApproval: list } = gateConfig();
  return Array.isArray(list) ? list.filter((entry): entry is Gate => typeof entry === 'string' && isGate(entry)) : [];
}

// Repositories where a plain push to the base branch is allowed.
function directPushRepos(): string[] {
  const raw = gateConfig();
  try {
    if (!Array.isArray(raw.directPushRepos)) return [];
    return raw.directPushRepos
      .filter((entry): entry is string => typeof entry === 'string' && entry !== '')
      .map(entry => {
        const dir = path.resolve(expandHome(entry));
        return fs.existsSync(dir) ? fs.realpathSync(dir) : dir;
      });
  } catch {
    return [];
  }
}

export function createGateContext(): GateContext {
  const root = repoRoot(import.meta.dirname);
  const flow = createFlow();
  const repository = createGitRepository();

  return {
    baseBranches: (process.env.SLUIS_BASE_BRANCHES ?? 'main,master,develop').split(','),
    directPushRepos: directPushRepos(),
    withoutApproval: withoutApproval(),
    askDeveloper: (gate, subject, action) => askInApp(createFileAsks(asksDir), { gate, subject, action }),
    topLevel: repository.topLevel,
    protectedPaths: [
      home,
      path.join(os.homedir(), '.claude', 'settings.json'),
      ...(root === undefined ? [] : PROTECTED_IN_REPO.map(p => path.join(root, p))),
    ],
    now: () => new Date(),
    currentBranch: repository.currentBranch,
    gitAlias: repository.gitAlias,
    handoffTicket: flow.handoffTicket,
    findApproval: (gate, subject): Approval | undefined => {
      const stored = approvalStore.find(gate, subject);
      return stored !== undefined && isGate(stored.gate)
        ? { gate: stored.gate, subject: stored.subject, approvedAt: stored.approvedAt }
        : undefined;
    },
    consumeApproval: approval => approvalStore.remove(approval.gate, approval.subject),
  };
}
