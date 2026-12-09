import fs from 'node:fs';
import path from 'node:path';

import type { StoredTab, TabStore } from '../../../ports/tabs';

function isStoredTab(value: unknown): value is StoredTab {
  if (typeof value !== 'object' || value === null) return false;
  const tab = value as Record<string, unknown>;
  return ['ticket', 'title', 'url', 'workspace', 'dir', 'openedAt'].every(
    key => typeof tab[key] === 'string',
  );
}

export function createFileTabStore(file: string): TabStore {
  const read = (): StoredTab[] => {
    if (!fs.existsSync(file)) return [];
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed) ? parsed.filter(isStoredTab) : [];
  };
  const write = (tabs: StoredTab[]) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(tabs, null, 2)}\n`);
    fs.renameSync(temp, file);
  };

  return {
    list: read,
    save: tab => write([...read().filter(t => t.ticket !== tab.ticket), tab]),
    remove: ticket => write(read().filter(t => t.ticket !== ticket)),
  };
}
