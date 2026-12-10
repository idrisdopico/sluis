import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFileAsks } from '../../src/adapters/asks/file';
import { askInApp } from '../../src/cli/setup';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-asks-'));
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const request = { id: 'r-1', gate: 'handoff', subject: 'ABC-1', action: 'Handing ABC-1 off for review', pid: process.pid };

describe('file asks', () => {
  it('shows a posted request until it is answered, then gives the answer', () => {
    const asks = createFileAsks(dir);
    asks.post(request);

    expect(asks.pending()).toEqual([request]);
    asks.answer('r-1', 'yes');
    expect(asks.pending()).toEqual([]);
    expect(asks.answerOf('r-1')).toBe('yes');
  });

  it('forgets a withdrawn request and ignores answers to requests that are gone', () => {
    const asks = createFileAsks(dir);
    asks.post(request);
    asks.withdraw('r-1');
    asks.answer('r-1', 'yes');

    expect(asks.pending()).toEqual([]);
    expect(asks.answerOf('r-1')).toBeUndefined();
  });

  it('listens only while the app that said so is still running', () => {
    const asks = createFileAsks(dir);
    expect(asks.listening()).toBe(false);

    asks.listen(process.pid);
    expect(asks.listening()).toBe(true);

    asks.listen(2 ** 22 + 12345);
    expect(asks.listening()).toBe(false);
  });

  it('no longer asks a request whose gate was stopped', () => {
    const asks = createFileAsks(dir);
    asks.post({ ...request, pid: 2 ** 22 + 12345 });

    expect(asks.pending()).toEqual([]);
  });

  it('refuses an id that could name a file outside the folder', () => {
    expect(() => createFileAsks(dir).post({ ...request, id: '../x' })).toThrow('Not a request id');
  });
});

describe('askInApp', () => {
  const ask = { gate: 'handoff' as const, subject: 'ABC-1', action: 'Handing ABC-1 off for review' };

  it('waits for the answer from the app, then takes the request away', () => {
    const asks = createFileAsks(dir);
    asks.listen(process.pid);
    const answerSoon = asks.post.bind(asks);
    asks.post = posted => {
      answerSoon(posted);
      asks.answer(posted.id, 'yes');
    };

    expect(askInApp(asks, ask)).toBe('yes');
    expect(fs.readdirSync(dir)).toEqual(['app.pid']);
  });

  it('stops waiting when the app quits before an answer', () => {
    const asks = createFileAsks(dir);
    asks.listen(process.pid);
    const post = asks.post.bind(asks);
    asks.post = posted => {
      post(posted);
      asks.listen(2 ** 22 + 12345);
    };

    expect(askInApp(asks, ask)).toBe('gone');
    expect(fs.readdirSync(dir)).toEqual(['app.pid']);
  });

  it('asks nothing when the app is not running', () => {
    const asks = createFileAsks(dir);

    expect(askInApp(asks, ask)).toBeUndefined();
    expect(fs.existsSync(dir) ? fs.readdirSync(dir) : []).toEqual([]);
  });
});
