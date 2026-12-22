import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe('loadHubConfig', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('starts agents on Opus 5.6 when no agent command is set', async () => {
    vi.stubEnv('SLUIS_CONFIG', path.join(os.tmpdir(), 'sluis-missing', 'config.json'));
    const { loadHubConfig } = await import('../../src/cli/config.js');

    expect(loadHubConfig().agentCommand).toBe('claude --model claude-opus-5-6');
  });
});
