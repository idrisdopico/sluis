import path from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const eslint = new ESLint({ cwd: root, ignore: false });
// import/no-cycle reads every linted file from disk and crashes on the
// in-memory files below, so it is off for those and tested on real files.
const eslintForText = new ESLint({
  cwd: root,
  overrideConfig: { rules: { 'import/no-cycle': 'off' } },
});

async function lintAs(filePath: string, code: string) {
  const [result] = await eslintForText.lintText(code, {
    filePath: path.join(root, filePath),
  });
  return (result?.messages ?? []).map(m => `${m.ruleId}: ${m.message}`);
}

describe('architecture rules', () => {
  it('rule 1: rejects an import past a domain public file', async () => {
    const messages = await lintAs(
      'src/domains/task/deep.ts',
      "import { GATES } from '../gate/approval';\nexport const g = GATES;\n",
    );

    expect(messages).toEqual([
      "import/no-restricted-paths: Unexpected path \"../gate/approval\" imported in restricted zone. Rule 1: import 'gate' only through its index.ts.",
    ]);
  });

  it('rule 1: accepts the same import through the public file', async () => {
    const messages = await lintAs(
      'src/domains/task/ok.ts',
      "import { GATES } from '../gate';\nexport const g = GATES;\n",
    );

    expect(messages).toEqual([]);
  });

  it('rule 2: rejects gate depending on another domain', async () => {
    const messages = await lintAs(
      'src/domains/gate/uses-task.ts',
      "import { STAGES } from '../task';\nexport const s = STAGES;\n",
    );

    expect(messages).toEqual([
      "import/no-restricted-paths: Unexpected path \"../task\" imported in restricted zone. Rule 2: 'gate' may not depend on 'task'.",
    ]);
  });

  it('rule 2: rejects workspace and status depending on each other', async () => {
    const messages = await lintAs(
      'src/domains/status/uses-workspace.ts',
      "import type { Workspace } from '../workspace';\nexport type W = Workspace;\n",
    );

    expect(messages).toEqual([
      "import/no-restricted-paths: Unexpected path \"../workspace\" imported in restricted zone. Rule 2: 'status' may not depend on 'workspace'.",
    ]);
  });

  it('rule 3: rejects a domain importing an adapter', async () => {
    const messages = await lintAs(
      'src/domains/task/uses-adapter.ts',
      "import { createPluginFlow } from '../../adapters/flow/plugin';\nexport const f = createPluginFlow;\n",
    );

    expect(messages).toEqual([
      'import/no-restricted-paths: Unexpected path "../../adapters/flow/plugin" imported in restricted zone. Rule 3: only src/cli wires an adapter to a port.',
    ]);
  });

  it('rule 4: rejects an adapter importing a domain', async () => {
    const messages = await lintAs(
      'src/adapters/flow/plugin/uses-domain.ts',
      "import { STAGES } from '../../../domains/task';\nexport const s = STAGES;\n",
    );

    expect(messages).toEqual([
      'import/no-restricted-paths: Unexpected path "../../../domains/task" imported in restricted zone. Rule 4: an adapter imports only its own port.',
    ]);
  });

  it('rule 5: rejects a flow-specific name outside the flow adapters', async () => {
    const messages = await lintAs(
      'src/domains/task/names-flow.ts',
      "export const command = '/flow:start';\nexport const dir = `${'x'}/.claude/flow/y`;\n",
    );

    expect(messages).toEqual([
      'no-restricted-syntax: Rule 5: flow-specific names belong in src/adapters/flow only.',
      'no-restricted-syntax: Rule 5: flow-specific names belong in src/adapters/flow only.',
    ]);
  });

  it('rule 5: allows the same name inside a flow adapter', async () => {
    const messages = await lintAs(
      'src/adapters/flow/plugin/names-flow.ts',
      "export const command = '/flow:start';\n",
    );

    expect(messages).toEqual([]);
  });

  it('rule 6: rejects an import cycle', async () => {
    const [result] = await eslint.lintFiles(['lint-fixtures/cycle/a.ts']);
    const rules = (result?.messages ?? []).map(m => m.ruleId);

    expect(rules).toEqual(['import/no-cycle']);
  });

  it('refuses inline disable comments', async () => {
    const messages = await lintAs(
      'src/domains/gate/disabled.ts',
      "// eslint-disable-next-line import/no-restricted-paths\nimport { STAGES } from '../task';\nexport const s = STAGES;\n",
    );

    expect(messages.some(m => m.includes("Rule 2: 'gate' may not depend"))).toBe(true);
  });
});
