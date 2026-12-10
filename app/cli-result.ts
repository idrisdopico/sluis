import type { CliResult } from './bridge';

type CliError = (Error & { killed?: boolean }) | null;

export function cliResult(error: CliError, stdout: string, stderr: string): CliResult & { stdout: string } {
  const output = (error === null ? stdout : stderr.trim() !== '' ? stderr : stdout).trim();
  const message =
    error?.killed === true && output === '' ? 'Sluis did not finish within a minute and was stopped.' : output.replace(/^sluis: /, '');
  return { ok: error === null, message, stdout };
}
