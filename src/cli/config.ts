import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type HubConfig = {
  flow: {
    adapter: string;
    pluginDir?: string;
    mainCheckout?: string;
    artifactRoot: string;
    handoffState: string;
  };
  agentCommand: string;
  browserApp: string;
  browserProfile?: string;
  ticketPrefix?: string;
  stateDir: string;
};

export const CONFIG_FILE =
  process.env.SLUIS_CONFIG ?? path.join(os.homedir(), '.config', 'sluis', 'config.json');

function expand(value: string | undefined): string | undefined {
  return value?.replace(/^~(?=$|\/)/, os.homedir());
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function readConfig(): unknown {
  if (!fs.existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function loadHubConfig(): HubConfig {
  const raw = readConfig();
  const config = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const flow = (config.flow ?? {}) as Record<string, unknown>;
  const pluginDir = expand(text(flow.pluginDir));
  const mainCheckout = expand(text(flow.mainCheckout));
  const browserProfile = text(config.browserProfile);
  const ticketPrefix = text(config.ticketPrefix);

  return {
    flow: {
      adapter: text(flow.adapter) ?? 'plugin',
      ...(pluginDir !== undefined ? { pluginDir } : {}),
      ...(mainCheckout !== undefined ? { mainCheckout } : {}),
      artifactRoot:
        expand(text(flow.artifactRoot)) ?? path.join(os.homedir(), '.sluis', 'artifacts'),
      handoffState: text(flow.handoffState) ?? 'In Review',
    },
    agentCommand: text(config.agentCommand) ?? 'claude --model claude-opus-5-6',
    browserApp: text(config.browserApp) ?? 'Google Chrome',
    ...(browserProfile !== undefined ? { browserProfile } : {}),
    ...(ticketPrefix !== undefined ? { ticketPrefix } : {}),
    stateDir: path.join(os.homedir(), '.sluis'),
  };
}
