import fs from 'node:fs';
import path from 'node:path';

import type { Moved } from './close-after-move';

const TICKET = /^[A-Z][A-Z0-9]+-\d+$/;

// Written by the app only; removed with its last ticket. A tab moved just before the app
// restarts still closes when its agent is done.
export function loadMoved(file: string): Moved {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return new Map();
    return new Map(
      Object.entries(value).filter((entry): entry is [string, boolean] => TICKET.test(entry[0]) && typeof entry[1] === 'boolean'),
    );
  } catch {
    return new Map();
  }
}

export function saveMoved(file: string, moved: Moved): void {
  if (moved.size === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(Object.fromEntries(moved))}\n`);
  fs.renameSync(temp, file);
}
