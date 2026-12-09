import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createFileTabStore } from '../../src/adapters/tabs/file';
import type { StoredTab } from '../../src/ports/tabs';

const tab = (ticket: string): StoredTab => ({
  ticket,
  title: `${ticket}: title`,
  url: '',
  workspace: ticket,
  dir: '/tmp',
  openedAt: '2026-12-09T10:00:00.000Z',
});

describe('createFileTabStore', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the saved tabs readable when a write stops halfway', () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sluis-tabs-')), 'tabs.json');
    const store = createFileTabStore(file);
    store.save(tab('ABC-1'));

    const write = fs.writeFileSync.bind(fs);
    vi.spyOn(fs, 'writeFileSync').mockImplementation((target, data) => {
      write(target, String(data).slice(0, 10));
      throw new Error('disk full');
    });
    expect(() => store.save(tab('ABC-2'))).toThrow('disk full');
    vi.restoreAllMocks();

    expect(store.list().map(t => t.ticket)).toEqual(['ABC-1']);
  });
});
