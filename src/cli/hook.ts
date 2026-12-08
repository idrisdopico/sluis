import { decide } from '../domains/gate';
import type { ToolCall } from '../domains/gate';

import { createGateContext } from './setup';

const RELEVANT_COMMAND = /push|commit|hookspath|\bgh\b|approve|transition|\.sluis|eval|-c\b/i;
const BLOCK = 2;

function readToolCall(raw: string): ToolCall | undefined {
  const input: unknown = JSON.parse(raw);
  if (typeof input !== 'object' || input === null) return undefined;
  const { tool_name: tool, cwd, tool_input: toolInput } = input as Record<string, unknown>;
  if (typeof tool !== 'string' || typeof cwd !== 'string') return undefined;
  const fields = (toolInput ?? {}) as Record<string, unknown>;
  const filePath = fields.file_path ?? fields.notebook_path;

  return {
    tool,
    cwd,
    ...(typeof fields.command === 'string' ? { command: fields.command } : {}),
    ...(typeof filePath === 'string' ? { filePath } : {}),
  };
}

function isWorthChecking(call: ToolCall): boolean {
  if (call.tool !== 'Bash') return call.filePath !== undefined;
  return call.command !== undefined && RELEVANT_COMMAND.test(call.command);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

async function main(): Promise<number> {
  let call: ToolCall | undefined;
  try {
    call = readToolCall(await readStdin());
  } catch {
    console.error('Sluis gate: could not read the tool call, nothing was checked.');
    return 1;
  }
  if (call === undefined || !isWorthChecking(call)) return 0;

  try {
    const decision = decide(call, createGateContext());
    if (decision.allowed) return 0;
    console.error(`Sluis gate: ${decision.reason}`);
    return BLOCK;
  } catch (error) {
    console.error(`Sluis gate could not check this action, so it is blocked: ${String(error)}`);
    return BLOCK;
  }
}

process.exitCode = await main();
