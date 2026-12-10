import { describe, expect, it } from 'vitest';

import { cliResult } from '../../app/cli-result';

describe('what the app says after running the CLI', () => {
  it('passes on what the CLI printed', () => {
    expect(cliResult(null, 'Switched to ABC-1.\n', '')).toEqual({ ok: true, message: 'Switched to ABC-1.', stdout: 'Switched to ABC-1.\n' });
  });

  it('gives the error without the program name', () => {
    expect(cliResult(new Error('exit 1'), '', 'sluis: ABC-1 is already being opened.\n')).toMatchObject({
      ok: false,
      message: 'ABC-1 is already being opened.',
    });
  });

  it('says so when the CLI was stopped for taking too long, instead of nothing', () => {
    const stopped = Object.assign(new Error('timeout'), { killed: true });

    expect(cliResult(stopped, '', '')).toMatchObject({ ok: false, message: 'Sluis did not finish within a minute and was stopped.' });
  });
});
