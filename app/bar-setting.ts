import fs from 'node:fs';
import path from 'node:path';

// Written by the app only, from the tray menu. A missing or broken file means shown.
export function loadBarShown(file: string): boolean {
  try {
    const value: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return !(typeof value === 'object' && value !== null && Reflect.get(value, 'shown') === false);
  } catch {
    return true;
  }
}

export function saveBarShown(file: string, shown: boolean): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify({ shown })}\n`);
  fs.renameSync(temp, file);
}
