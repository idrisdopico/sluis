import fs from 'node:fs';
import path from 'node:path';

import type { ApprovalStore, StoredApproval } from '../../../ports/approvals';

function fileFor(dir: string, gate: string, subject: string): string {
  const safe = (value: string) => value.replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(dir, safe(subject), `${safe(gate)}.json`);
}

function isStoredApproval(value: unknown): value is StoredApproval {
  if (typeof value !== 'object' || value === null) return false;
  const { gate, subject, approvedAt } = value as Record<string, unknown>;
  return (
    typeof gate === 'string' &&
    typeof subject === 'string' &&
    typeof approvedAt === 'string'
  );
}

export function createFileApprovalStore(dir: string): ApprovalStore {
  return {
    find: (gate, subject) => {
      const file = fileFor(dir, gate, subject);
      if (!fs.existsSync(file)) return undefined;
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      return isStoredApproval(parsed) && parsed.gate === gate && parsed.subject === subject
        ? parsed
        : undefined;
    },
    save: approval => {
      const file = fileFor(dir, approval.gate, approval.subject);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(approval, null, 2)}\n`);
    },
    remove: (gate, subject) => {
      fs.rmSync(fileFor(dir, gate, subject), { force: true });
    },
  };
}
