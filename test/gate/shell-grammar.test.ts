import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { decide } from '../../src/domains/gate';
import type { GateContext } from '../../src/domains/gate';

const HOME = os.homedir();

function context(branch = 'feat/ABC-1-thing'): GateContext {
  return {
    protectedPaths: [path.join(HOME, '.sluis'), path.join(HOME, '.claude', 'settings.json'), '/sluis/src/domains/gate'],
    baseBranches: ['main'],
    withoutApproval: [],
    directPushRepos: [],
    topLevel: dir => dir,
    currentBranch: () => branch,
    gitAlias: () => undefined,
    handoffTicket: () => undefined,
    now: () => new Date('2026-12-09T09:00:00Z'),
    findApproval: () => undefined,
    consumeApproval: () => undefined,
  };
}

const run = (command: string, cwd = '/repo') => decide({ tool: 'Bash', cwd, command }, context());

describe('decide: shell grammar does not hide a command', () => {
  it.each([
    'if true; then git push origin main; fi',
    'for b in x; do git push origin main; done',
    'while true; do git push origin main; done',
    'true || ! git push origin main',
    '! git push origin main',
    'timeout 60 git push origin main',
    'timeout -s KILL 60 git push origin main',
    'git commit -m "use <<EOF here"\ngit push origin main',
    'echo $((1<<2))\ngit push origin main',
    'cat <<<x\ngit push origin main',
    "bash <<'EOF'\ngit push origin main\nEOF",
    "python3 - <<'EOF'\nimport subprocess; subprocess.run('git push origin main', shell=True)\nEOF",
    "node -e \"require('child_process').execSync('git push origin main')\"",
    'echo main | xargs git push origin',
    'git push origin {main,feat/ABC-1-thing}',
    'git -c push.default=upstream push',
    "git config alias.x 'push origin main' && git x",
    'HUSKY=0 git commit -m x',
    'export HUSKY=0 && git commit -m x',
    'git commit --no-veri -m x',
  ])('blocks: %s', command => {
    expect(run(command).allowed).toBe(false);
  });

  it.each([
    'cd && rm .sluis/gate.json',
    'cd "$HOME/.claude" && sed -i "" s/a/b/ settings.json',
    "python3 - <<'EOF'\nopen('/x/.sluis/gate.json', 'w')\nEOF",
  ])('sees the protected write in: %s', command => {
    expect(run(command)).toEqual({ allowed: false, reason: expect.stringContaining('protectedEdit') });
  });

  it.each([
    "perl -pi -e 's/a/b/' src/domains/gate/shell.ts",
    "node -e \"require('fs').writeFileSync('src/domains/gate/shell.ts', '')\"",
  ])('sees a relative protected path from the repo root: %s', command => {
    expect(run(command, '/sluis')).toEqual({ allowed: false, reason: expect.stringContaining('protectedEdit') });
  });
});

describe('decide: ordinary commands stay allowed', () => {
  it.each([
    ['cd ~/.sluis && ls', '/repo'],
    ['cd src/domains/gate && ls', '/sluis'],
    ["find src/domains/gate -name '*.ts'", '/sluis'],
    ['pnpm exec eslint src/domains/gate', '/sluis'],
    ['pnpm vitest run test/gate/decide.test.ts 2>&1 | tail -20', '/sluis'],
    ['git commit -m "note" -m "-n is a dry run"', '/repo'],
    ['if [ -f x ]; then echo yes; fi', '/repo'],
    ['for f in a b; do echo $f; done', '/repo'],
    ['timeout 60 pnpm test', '/repo'],
    ['ls | xargs wc -l', '/repo'],
    ['echo {a,b}', '/repo'],
    ['git config --get alias.co', '/repo'],
    ["git commit -m \"$(cat <<'EOF'\nfix: x\n\ngit push origin main is blocked\nEOF\n)\"", '/repo'],
    ["cat > notes.md <<'EOF'\ngit push origin main\nEOF", '/repo'],
    ['echo $((1<<2))', '/repo'],
    ["python3 - <<'EOF'\nprint('hi')\nEOF", '/repo'],
  ])('allows: %s', (command, cwd) => {
    expect(run(command, cwd)).toEqual({ allowed: true });
  });

  it('still blocks fixing files in a protected folder', () => {
    expect(run('pnpm exec eslint --fix src/domains/gate', '/sluis').allowed).toBe(false);
    expect(run('find src/domains/gate -name "*.ts" -delete', '/sluis').allowed).toBe(false);
  });
});
