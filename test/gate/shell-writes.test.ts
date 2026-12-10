import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { decide } from '../../src/domains/gate';
import type { Approval, GateContext } from '../../src/domains/gate';

const NOW = new Date('2026-12-08T12:00:00Z');
const HOME = os.homedir();

function context(approvals: Approval[] = [], branch = 'feat/ABC-1-thing'): GateContext {
  return {
    protectedPaths: [path.join(HOME, '.sluis'), path.join(HOME, '.claude', 'settings.json'), '/sluis/dist'],
    baseBranches: ['main'],
    withoutApproval: [],
    directPushRepos: [],
    topLevel: dir => dir,
    currentBranch: () => branch,
    gitAlias: () => undefined,
    handoffTicket: () => undefined,
    now: () => NOW,
    findApproval: (gate, subject) => approvals.find(a => a.gate === gate && a.subject === subject),
    consumeApproval: () => undefined,
  };
}

const bash = (command: string, cwd = '/repo') => ({ tool: 'Bash', cwd, command });

describe('decide: shell commands that change protected files', () => {
  it.each([
    `echo '{"gate":"forcePush"}' > ~/.sluis/approvals/ABC-1/forcePush.json`,
    'echo x >> $HOME/.sluis/gate.json',
    'echo x &> ~/.sluis/gate.json',
    'D=~/.sluis; echo x > $D/approvals/a.json',
    'export D="$HOME/.sluis" && printf x > "${D}/gate.json"',
    'cd ~/.sluis && echo x > approvals/a.json',
    "sed -i '' 's/sluis//' ~/.claude/settings.json",
    'rm /sluis/dist/hook.mjs',
    'cp /tmp/x ~/.sluis/gate.json',
    'tee ~/.sluis/gate.json < /tmp/x',
    `python3 -c "open('~/.sluis/gate.json', 'w')"`,
    `node -e "require('fs').writeFileSync(process.env.HOME + '/.sluis/gate.json', '')"`,
    'bash -c "echo x > ~/.sluis/a.json"',
    `node -e "require('fs').rmSync(require('path').join(require('os').homedir(), '.sluis'), { recursive: true })"`,
    `python3 -c "import pathlib; (pathlib.Path.home() / '.sluis/gate.json').write_text('')"`,
    'dd if=/tmp/x of=/sluis/dist/hook.mjs',
    'R=/bin/rm; $R /sluis/dist/main.mjs',
    '$UNKNOWN /sluis/dist/main.mjs',
    'N=/usr/local/bin/node; $N -e "x" /sluis/dist/main.mjs',
    'for f in /sluis/dist/hook.mjs; do rm "$f"; done',
    'for f in /sluis/dist/hook.mjs; do cat /tmp/x > "$f"; done',
    'for f in /sluis/dist/hook.mjs; do cat "$f"; cp /tmp/x "$f"; done',
    'for f in /sluis/dist/hook.mjs; do cat $(rm "$f"); done',
    'for f in /sluis/dist/hook.mjs; do cat "$f"',
  ])('needs the developer: %s', command => {
    expect(decide(bash(command), context())).toEqual({
      allowed: false,
      reason: expect.stringContaining('sluis approve protectedEdit sluis'),
    });
  });

  it.each([
    'cat ~/.sluis/tabs.json',
    'ls -la ~/.sluis/context/',
    'grep -n hooks ~/.claude/settings.json',
    'sed -n 1,5p ~/.claude/settings.json',
    'node /sluis/dist/main.mjs tabs --json',
    'N=/usr/local/bin/node; M=/sluis/dist/main.mjs; $N $M close ABC-1 --check',
    'git -C /sluis diff -- dist',
    'for f in /sluis/dist/hook.mjs /sluis/dist/main.mjs; do cat "$f"; done',
    'for f in ~/.sluis/sessions/*.json; do echo "$f"; cat "$f" | head -3; done',
    'echo done > /tmp/out.txt',
    'pnpm test 2>&1 | tail -5',
    'D=/tmp/scratch; echo x > $D/out.txt',
    `node -e "console.log(apps.find(app => app.id === 'local.sluis.app'))"`,
    `python3 -c "print(open('/tmp/x').read().replace('.sluis-old', ''))"`,
  ])('leaves reading and ordinary work alone: %s', command => {
    expect(decide(bash(command), context())).toEqual({ allowed: true });
  });

  it('lets a change through on a fresh protectedEdit approval', () => {
    const approval: Approval = { gate: 'protectedEdit', subject: 'sluis', approvedAt: NOW.toISOString() };

    expect(decide(bash('echo x > ~/.sluis/gate.json'), context([approval]))).toEqual({ allowed: true });
  });
});

describe('decide: redirects are never a push target', () => {
  it.each([
    'git push origin 2>&1 | tail -5',
    'git push origin 2>/dev/null',
    'git push origin main>/dev/null',
    'git push --force origin 2>&1',
    'git push &> /tmp/push.log',
  ])('sees the push to main in: %s', command => {
    expect(decide(bash(command), context([], 'main'))).toEqual({
      allowed: false,
      reason: expect.stringContaining("Pushing to the base branch 'main' is never allowed."),
    });
  });

  it('still allows the same push on a ticket branch', () => {
    expect(decide(bash('git push -u origin feat/ABC-1-thing 2>&1 | tail -3'), context())).toEqual({
      allowed: true,
    });
  });
});

describe('decide: heredoc bodies are input, not commands', () => {
  it('ignores commands written as text in a quoted heredoc', () => {
    const command =
      "cat >> /repo/notes.md <<'EOF'\nnever `git -c alias.x=push x origin main`\ngit push origin main\nEOF\necho done";

    expect(decide(bash(command), context([], 'main'))).toEqual({ allowed: true });
  });

  it('still reads the commands after the heredoc', () => {
    const command = "cat > /repo/a.md <<'EOF'\ntext\nEOF\ngit push origin main";

    expect(decide(bash(command), context([], 'main')).allowed).toBe(false);
  });

  it('still reads what a bare heredoc runs', () => {
    const command = 'cat > /repo/a.md <<EOF\n$(git push origin main)\nEOF';

    expect(decide(bash(command), context([], 'main')).allowed).toBe(false);
  });

  it('still sees a heredoc written into a protected path', () => {
    const command = "cat > ~/.sluis/gate.json <<'EOF'\n{}\nEOF";

    expect(decide(bash(command), context()).allowed).toBe(false);
  });
});
