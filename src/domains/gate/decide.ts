import path from 'node:path';

import type { Approval, Gate } from './approval';
import { isFresh, isSingleUse } from './approval';
import { checkCommand } from './command-rules';
import type { CommandContext, Finding } from './command-rules';
import { PROTECTED_SUBJECT, isInside } from './protected-writes';

export type ToolCall = {
  tool: string;
  cwd: string;
  command?: string;
  filePath?: string;
};

// Gates the developer can answer with a button in the Sluis app instead of a terminal.
const ASKABLE: readonly Gate[] = ['handoff'];

export type AskOutcome = 'yes' | 'no' | 'gone';

export type GateContext = CommandContext & {
  // Undefined when the app is not there to ask; the gate then asks for `sluis approve`.
  askDeveloper?: (gate: Gate, subject: string, action: string) => AskOutcome | undefined;
  withoutApproval: readonly Gate[];
  now: () => Date;
  findApproval: (gate: Gate, subject: string) => Approval | undefined;
  consumeApproval: (approval: Approval) => void;
};

export type Decision = { allowed: true } | { allowed: false; reason: string };

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

function fileFindings(call: ToolCall, context: GateContext): Finding[] {
  if (!FILE_TOOLS.has(call.tool) || call.filePath === undefined) return [];
  const file = path.resolve(call.cwd, call.filePath);
  if (!context.protectedPaths.some(p => isInside(file, p))) return [];
  return [
    {
      kind: 'approval',
      gate: 'protectedEdit',
      subject: PROTECTED_SUBJECT,
      action: `Changing the protected file ${file}`,
    },
  ];
}

function bashFindings(call: ToolCall, context: GateContext): Finding[] {
  if (call.tool !== 'Bash' || call.command === undefined) return [];
  return checkCommand(call.command, call.cwd, context);
}

function blocked(action: string, gate: Gate, subject: string): Decision {
  return {
    allowed: false,
    reason:
      `${action} needs the developer's approval. Stop and ask them to run ` +
      `\`sluis approve ${gate} ${subject}\` in their own terminal. ` +
      'Do not look for another way to do this.',
  };
}

function refused(action: string, answer: Exclude<AskOutcome, 'yes'>): Decision {
  const what = answer === 'no' ? 'said Not now to' : 'closed Sluis without answering';
  return {
    allowed: false,
    reason:
      `The developer ${what} ${action} in the Sluis window. ` +
      'Stop, tell them it was not done, and do not try again or look for another way unless they ask.',
  };
}

export function decide(call: ToolCall, context: GateContext): Decision {
  const findings = [...fileFindings(call, context), ...bashFindings(call, context)];
  const approvals: Approval[] = [];

  for (const finding of findings) {
    if (finding.kind === 'deny') {
      return { allowed: false, reason: `${finding.reason} Do not look for another way to do this.` };
    }
    const listed = context.withoutApproval.includes(finding.gate);
    // The gate guards its own code, so its own approval can never be switched off.
    if (listed && finding.gate !== 'protectedEdit') continue;
    const approval = context.findApproval(finding.gate, finding.subject);
    if (approval === undefined || !isFresh(approval, context.now())) {
      const answer = ASKABLE.includes(finding.gate)
        ? context.askDeveloper?.(finding.gate, finding.subject, finding.action)
        : undefined;
      if (answer === 'yes') continue;
      if (answer !== undefined) return refused(finding.action, answer);
      const decision = blocked(finding.action, finding.gate, finding.subject);
      return listed && !decision.allowed
        ? { allowed: false, reason: `${decision.reason} (protectedEdit is ignored in withoutApproval in ~/.sluis/gate.json.)` }
        : decision;
    }
    approvals.push(approval);
  }

  approvals
    .filter(approval => isSingleUse(approval.gate))
    .forEach(approval => context.consumeApproval(approval));
  return { allowed: true };
}
