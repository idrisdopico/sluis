import path from 'node:path';

import type { Approval, Gate } from './approval';
import { isFresh, isSingleUse } from './approval';
import { checkCommand } from './command-rules';
import type { CommandContext, Finding } from './command-rules';

export type ToolCall = {
  tool: string;
  cwd: string;
  command?: string;
  filePath?: string;
};

export type GateContext = CommandContext & {
  protectedPaths: readonly string[];
  now: () => Date;
  findApproval: (gate: Gate, subject: string) => Approval | undefined;
  consumeApproval: (approval: Approval) => void;
};

export type Decision = { allowed: true } | { allowed: false; reason: string };

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const PROTECTED_SUBJECT = 'sluis';

function isInside(file: string, protectedPath: string): boolean {
  const relative = path.relative(protectedPath, file);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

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

export function decide(call: ToolCall, context: GateContext): Decision {
  const findings = [...fileFindings(call, context), ...bashFindings(call, context)];
  const approvals: Approval[] = [];

  for (const finding of findings) {
    if (finding.kind === 'deny') {
      return { allowed: false, reason: `${finding.reason} Do not look for another way to do this.` };
    }
    const approval = context.findApproval(finding.gate, finding.subject);
    if (approval === undefined || !isFresh(approval, context.now())) {
      return blocked(finding.action, finding.gate, finding.subject);
    }
    approvals.push(approval);
  }

  approvals
    .filter(approval => isSingleUse(approval.gate))
    .forEach(approval => context.consumeApproval(approval));
  return { allowed: true };
}
