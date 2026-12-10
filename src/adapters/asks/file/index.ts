import fs from 'node:fs';
import path from 'node:path';

import type { AskAnswer, AskChannel, AskRequest } from '../../../ports/asks';

const ID = /^[A-Za-z0-9-]+$/;

function isRequest(value: unknown): value is AskRequest {
  if (typeof value !== 'object' || value === null) return false;
  const { id, gate, subject, action, pid } = value as Record<string, unknown>;
  return (
    [id, gate, subject, action].every(field => typeof field === 'string') &&
    ID.test(String(id)) &&
    typeof pid === 'number' &&
    Number.isInteger(pid)
  );
}

function readJson(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

// The gate posts a request and waits; the app shows it and writes the answer next to it.
export function createFileAsks(dir: string): AskChannel {
  const requestFile = (id: string) => path.join(dir, `${id}.json`);
  const answerFile = (id: string) => path.join(dir, `${id}.answer`);
  const pidFile = path.join(dir, 'app.pid');

  return {
    listening: () => {
      const pid = Number(readJson(pidFile));
      return Number.isInteger(pid) && pid > 0 && isAlive(pid);
    },
    listen: pid => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(pidFile, String(pid));
    },
    post: request => {
      if (!ID.test(request.id)) throw new Error(`Not a request id: ${request.id}`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(requestFile(request.id), JSON.stringify(request));
    },
    pending: () => {
      if (!fs.existsSync(dir)) return [];
      return fs
        .readdirSync(dir)
        .filter(name => name.endsWith('.json'))
        .map(name => readJson(path.join(dir, name)))
        .filter(isRequest)
        .filter(request => isAlive(request.pid) && !fs.existsSync(answerFile(request.id)));
    },
    answer: (id, answer) => {
      if (!ID.test(id) || !fs.existsSync(requestFile(id))) return;
      fs.writeFileSync(answerFile(id), answer);
    },
    answerOf: (id): AskAnswer | undefined => {
      try {
        const text = fs.readFileSync(answerFile(id), 'utf8').trim();
        return text === 'yes' || text === 'no' ? text : undefined;
      } catch {
        return undefined;
      }
    },
    withdraw: id => {
      fs.rmSync(requestFile(id), { force: true });
      fs.rmSync(answerFile(id), { force: true });
    },
  };
}
