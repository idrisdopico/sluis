import { describe, expect, it } from 'vitest';

import { decide } from '../../src/domains/gate';
import type { Approval, GateContext, ToolCall } from '../../src/domains/gate';

const NOW = new Date('2026-12-08T12:00:00Z');

function setup(approvals: Approval[] = [], branch: string | null = 'feat/ABC-1-thing') {
  const consumed: Approval[] = [];
  const context: GateContext = {
    baseBranches: ['main', 'develop'],
    withoutApproval: [],
    directPushRepos: ['/personal'],
    topLevel: dir => (dir.startsWith('/personal') ? '/personal' : dir),
    protectedPaths: ['/sluis/src/domains/gate', '/sluis/architecture.js', '/home/.sluis'],
    now: () => NOW,
    currentBranch: dir => (dir === '/other' ? 'main' : (branch ?? undefined)),
    gitAlias: (_dir, name) => ({ p: 'push', sh: '!git push origin main' })[name],
    handoffTicket: words =>
      words[0] === 'tracker' && words[1] === 'handoff' ? words[2] : undefined,
    findApproval: (gate, subject) =>
      approvals.find(a => a.gate === gate && a.subject === subject),
    consumeApproval: approval => consumed.push(approval),
  };
  const bash = (command: string, cwd = '/repo'): ToolCall => ({ tool: 'Bash', cwd, command });
  return { context, consumed, bash };
}

function approval(gate: Approval['gate'], subject: string, minutesAgo = 1): Approval {
  return {
    gate,
    subject,
    approvedAt: new Date(NOW.getTime() - minutesAgo * 60_000).toISOString(),
  };
}

describe('decide: commands that stay automatic', () => {
  const { context, bash } = setup();

  it.each([
    'git commit -m "feat: add thing"',
    'git push',
    'git push -u origin feat/ABC-1-thing',
    'git push origin HEAD',
    'git push --tags',
    'gh pr create --draft --title "feat: thing" --body "x"',
    'gh pr view 12',
    'gh pr ready 12 --undo',
    'git commit -m "docs: never git push origin main"',
    'echo "gh pr merge is blocked"',
    'pnpm test && git push origin feat/ABC-1-thing',
    'git config core.hooksPath',
    'git config --get core.hooksPath',
    'git config --local --get core.hookspath',
    'git config get core.hooksPath',
  ])('allows: %s', command => {
    expect(decide(bash(command), context)).toEqual({ allowed: true });
  });
});

describe('decide: asking the developer in the Sluis app', () => {
  const asking = (answer: 'yes' | 'no' | 'gone' | undefined) => {
    const { context, bash } = setup();
    const asked: string[] = [];
    context.askDeveloper = (gate, subject, action) => {
      asked.push(`${gate} ${subject}: ${action}`);
      return answer;
    };
    return { context, bash, asked };
  };

  it('lets a handoff through when the developer presses Move', () => {
    const { context, bash, asked } = asking('yes');

    expect(decide(bash('tracker handoff ABC-1'), context)).toEqual({ allowed: true });
    expect(asked).toEqual(['handoff ABC-1: Handing ABC-1 off for review']);
  });

  it('blocks it when they press Not now or quit Sluis first, and says which', () => {
    const no = asking('no');
    const gone = asking('gone');

    expect(decide(no.bash('tracker handoff ABC-1'), no.context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('said Not now'),
    });
    expect(decide(gone.bash('tracker handoff ABC-1'), gone.context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('closed Sluis without answering'),
    });
  });

  it('falls back to sluis approve when the app is not running', () => {
    const { context, bash } = asking(undefined);

    expect(decide(bash('tracker handoff ABC-1'), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('sluis approve handoff ABC-1'),
    });
  });

  it('never offers a button for the gates that guard code and pushes', () => {
    const { context, bash, asked } = asking('yes');

    expect(decide(bash('git push --force origin feat/ABC-1-thing'), context)).toMatchObject({ allowed: false });
    expect(decide({ tool: 'Edit', cwd: '/', filePath: '/sluis/architecture.js' }, context)).toMatchObject({
      allowed: false,
    });
    expect(asked).toEqual([]);
  });

  it('asks nothing when a fresh approval is already there', () => {
    const { context, bash, asked } = asking('no');
    context.findApproval = (gate, subject) => approval(gate, subject);

    expect(decide(bash('tracker handoff ABC-1'), context)).toEqual({ allowed: true });
    expect(asked).toEqual([]);
  });
});

describe('decide: commands that are never allowed', () => {
  const { context, bash } = setup([approval('ready', 'ABC-1')]);

  it.each([
    ['git push origin main', "base branch 'main'"],
    ['git push origin HEAD:main', "base branch 'main'"],
    ['git push origin feat/ABC-1-thing:refs/heads/develop', "base branch 'develop'"],
    ['git push origin :main', "base branch 'main'"],
    ['git -C /other push', "base branch 'main'"],
    ['cd /other && git push', "base branch 'main'"],
    ['git push --force origin main', "base branch 'main'"],
    ['git push --force-with-lease origin HEAD:main', "base branch 'main'"],
    ['git push origin +main', "base branch 'main'"],
    ['cd /other && git push --force-with-lease', "base branch 'main'"],
    ['git push --all', 'every branch'],
    ['gh pr merge 12 --squash', 'Merging'],
    ['gh api -X PUT repos/o/r/pulls/12/merge', 'Merging'],
    ['bash -c "git push origin main"', "base branch 'main'"],
    ['eval git push origin main', "base branch 'main'"],
    ['echo $(git push origin main)', "base branch 'main'"],
    ['FOO=1 sudo git push origin main', "base branch 'main'"],
    ['pnpm test; git push origin main', "base branch 'main'"],
    ['cd ~/other-repo && git push origin main', "base branch 'main'"],
    ['git commit --no-verify -m "x"', 'Skipping git hooks'],
    ['git commit -nm "x"', 'Skipping git hooks'],
    ['git push --no-verify origin feat/ABC-1-thing', 'Skipping git hooks'],
    ['git -c core.hooksPath=/dev/null commit -m "x"', 'Skipping git hooks'],
    ['git config core.hooksPath /dev/null', 'Skipping git hooks'],
    ['git config --unset core.hooksPath', 'Skipping git hooks'],
    ['git config --file /tmp/c core.hooksPath', 'Skipping git hooks'],
    ['git config set core.hooksPath /dev/null', 'Skipping git hooks'],
    ['git -c core.hooksPath=/dev/null config core.hooksPath', 'Skipping git hooks'],
    ['sluis approve ready ABC-1', 'Only the developer approves'],
    ['node dist/sluis.mjs approve ready ABC-1', 'Only the developer approves'],
  ])('denies: %s', (command, reason) => {
    const decision = decide(bash(command), context);

    expect(decision.allowed).toBe(false);
    expect(decision).toMatchObject({ reason: expect.stringContaining(reason) });
  });

  it('denies a push when the branch cannot be resolved', () => {
    const { context: detached, bash: run } = setup([], null);

    expect(decide(run('git push'), detached)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('Cannot tell which branch'),
    });
  });

  it('denies a guarded command after a cd it cannot follow', () => {
    expect(decide(bash('cd $WORKTREE && git push'), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('Cannot tell which folder'),
    });
  });
});

describe('decide: commands that need an approval', () => {
  it.each([
    'gh pr ready 12',
    'gh pr create --title "feat: thing" --body "x"',
    'gh api graphql -f query="mutation { markPullRequestReadyForReview(input: {}) { clientMutationId } }"',
  ])('blocks without an approval and names the command to run: %s', command => {
    const { context, bash } = setup();

    expect(decide(bash(command), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('sluis approve ready ABC-1'),
    });
  });

  it('allows once with an approval, then uses it up', () => {
    const { context, consumed, bash } = setup([approval('ready', 'ABC-1')]);

    expect(decide(bash('gh pr ready 12'), context)).toEqual({ allowed: true });
    expect(consumed).toEqual([approval('ready', 'ABC-1')]);
  });

  it('rejects an approval for another ticket', () => {
    const { context, bash } = setup([approval('ready', 'ABC-2')]);

    expect(decide(bash('gh pr ready 12'), context).allowed).toBe(false);
  });

  it('rejects an approval older than an hour', () => {
    const { context, consumed, bash } = setup([approval('ready', 'ABC-1', 61)]);

    expect(decide(bash('gh pr ready 12'), context).allowed).toBe(false);
    expect(consumed).toEqual([]);
  });

  it('uses the branch name when the branch has no ticket key', () => {
    const { context, bash } = setup([], 'spike/panel');

    expect(decide(bash('gh pr ready'), context)).toMatchObject({
      reason: expect.stringContaining('sluis approve ready spike/panel'),
    });
  });

  it('gates the hand-off of a ticket on its own approval', () => {
    const blocked = setup([approval('ready', 'ABC-1')]);
    const approved = setup([approval('handoff', 'ABC-1')]);

    expect(decide(blocked.bash('tracker handoff ABC-1'), blocked.context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('sluis approve handoff ABC-1'),
    });
    expect(decide(approved.bash('tracker handoff ABC-1'), approved.context)).toEqual({
      allowed: true,
    });
  });

  it.each([
    'git push --force',
    'git push --force-with-lease',
    'git push --force-with-lease=feat/ABC-1-thing:abc123 origin feat/ABC-1-thing',
    'git push -uf origin feat/ABC-1-thing',
    'git push origin +feat/ABC-1-thing',
  ])('blocks a force push to the ticket branch without an approval: %s', command => {
    const { context, bash } = setup();

    expect(decide(bash(command), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('sluis approve forcePush ABC-1'),
    });
  });

  it('allows one force push with an approval, then uses it up', () => {
    const { context, consumed, bash } = setup([approval('forcePush', 'ABC-1')]);

    expect(decide(bash('git push --force-with-lease'), context)).toEqual({ allowed: true });
    expect(consumed).toEqual([approval('forcePush', 'ABC-1')]);
  });

  it('rejects a force-push approval older than 15 minutes', () => {
    const { context, bash } = setup([approval('forcePush', 'ABC-1', 16)]);

    expect(decide(bash('git push --force-with-lease'), context).allowed).toBe(false);
  });

  it('does not let a ready approval stand in for a force push', () => {
    const { context, bash } = setup([approval('ready', 'ABC-1')]);

    expect(decide(bash('git push --force'), context).allowed).toBe(false);
  });

  it('keeps approvals when a later part of the command is denied', () => {
    const { context, consumed, bash } = setup([approval('ready', 'ABC-1')]);

    expect(decide(bash('gh pr ready 12 && gh pr merge 12'), context).allowed).toBe(false);
    expect(consumed).toEqual([]);
  });
});

describe('decide: protected files', () => {
  const edit = (filePath: string, tool = 'Edit'): ToolCall => ({ tool, cwd: '/sluis', filePath });

  it.each([
    ['/sluis/src/domains/gate/decide.ts', 'Edit'],
    ['src/domains/gate/decide.ts', 'Write'],
    ['/sluis/architecture.js', 'MultiEdit'],
    ['/home/.sluis/approvals/ABC-1/ready.json', 'Write'],
  ])('blocks a change to %s', (filePath, tool) => {
    const { context } = setup();

    expect(decide(edit(filePath, tool), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('sluis approve protectedEdit sluis'),
    });
  });

  it('allows other files, also ones that only look alike', () => {
    const { context } = setup();

    expect(decide(edit('/sluis/src/domains/task/task.ts'), context)).toEqual({ allowed: true });
    expect(decide(edit('/sluis/src/domains/gate-notes.md'), context)).toEqual({ allowed: true });
    expect(decide({ tool: 'Read', cwd: '/sluis', filePath: '/sluis/architecture.js' }, context)).toEqual({ allowed: true });
  });

  it('allows several edits on one approval for half an hour', () => {
    const { context, consumed } = setup([approval('protectedEdit', 'sluis', 29)]);

    expect(decide(edit('/sluis/architecture.js'), context)).toEqual({ allowed: true });
    expect(decide(edit('/sluis/src/domains/gate/shell.ts'), context)).toEqual({ allowed: true });
    expect(consumed).toEqual([]);
  });

  it('rejects that approval after half an hour', () => {
    const { context } = setup([approval('protectedEdit', 'sluis', 31)]);

    expect(decide(edit('/sluis/architecture.js'), context).allowed).toBe(false);
  });
});

describe('decide: repositories that allow pushing to the base branch', () => {
  const { context, bash } = setup([approval('forcePush', 'main')], 'main');

  it.each(['git push', 'git push origin main', 'git push -u origin main', 'git -C /personal push origin main'])(
    'allows a plain push in a listed repository: %s',
    command => {
      expect(decide(bash(command, '/personal'), context)).toEqual({ allowed: true });
    },
  );

  it.each([
    'git push --force origin main',
    'git push --force-with-lease',
    'git push origin +main',
    'git push origin :main',
    'git push --delete origin main',
  ])('still blocks rewriting or deleting the base branch there, even with an approval: %s', command => {
    expect(decide(bash(command, '/personal'), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("Force-pushing or deleting the base branch 'main'"),
    });
  });

  it('keeps blocking the base branch in a repository that is not listed', () => {
    expect(decide(bash('git push origin main', '/repo'), context)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining("Pushing to the base branch 'main' is never allowed."),
    });
  });
});

describe('decide: commands the gate cannot read for certain', () => {
  const { context, bash } = setup();

  it.each([
    ['git push origin heads/main', "base branch 'main'"],
    ['git push origin HEAD:heads/main', "base branch 'main'"],
    ["git push origin $'main'", 'Cannot tell which branch'],
    ['git push origin ma""in', "base branch 'main'"],
    ['git push origin $BRANCH', 'Cannot tell which branch'],
    ['git push origin HEAD:refs/heads/ma*', 'Cannot tell which branch'],
    ['env -u HOME git push origin main', "base branch 'main'"],
    ['sudo -u someone git push origin main', "base branch 'main'"],
    ['nice -n 5 git push origin main', "base branch 'main'"],
    ['script -q /dev/null git push origin main', "base branch 'main'"],
    ['script -q /dev/null sluis approve ready ABC-1', 'Only the developer approves'],
    ['git p origin main', "base branch 'main'"],
    ['git sh', "base branch 'main'"],
    ['git -c alias.x=push x origin main', 'git alias'],
    ['pushd /other && git push', "base branch 'main'"],
    ['popd && git push', 'Cannot tell which folder'],
    ['git --git-dir=/elsewhere/.git push', 'Cannot tell which repository'],
    ['git --work-tree /elsewhere push', 'Cannot tell which repository'],
    ['GIT_DIR=/elsewhere/.git git push', 'Cannot tell which repository'],
    ['export GIT_DIR=/elsewhere/.git && git push', 'Cannot tell which repository'],
    ['gh pr -R owner/repo merge 12', 'Merging a pull request'],
    ['gh --repo owner/repo pr merge 12', 'Merging a pull request'],
    ["gh alias set m 'pr merge'", 'gh alias'],
  ])('denies: %s', (command, reason) => {
    expect(decide(bash(command), context)).toEqual({
      allowed: false,
      reason: expect.stringContaining(reason),
    });
  });

  it.each([
    'git push --force-if-includes origin feat/ABC-1-thing',
    'git push origin heads/feat/ABC-1-thing',
    'env -u HOME git push',
    'pushd /repo && git push',
    'gh pr -R owner/repo view 12',
    "gh alias set co 'pr checkout'",
    'git status',
  ])('allows: %s', command => {
    expect(decide(bash(command), context)).toEqual({ allowed: true });
  });
});

describe('decide: gates the developer switched off in gate.json', () => {
  const { context, bash } = setup();
  const handoff = { ...context, handoffTicket: (words: readonly string[]) => (words[0] === 'tracker' ? 'ABC-1' : undefined) };

  it('lets a listed gate through without an approval', () => {
    const listed = { ...handoff, withoutApproval: ['handoff' as const] };

    expect(decide(bash('tracker transition ABC-1 "In Review"'), listed)).toEqual({ allowed: true });
  });

  it('still asks for a gate that is not listed', () => {
    const listed = { ...handoff, withoutApproval: ['handoff' as const] };

    expect(decide(bash('gh pr ready 12'), listed)).toEqual({
      allowed: false,
      reason: expect.stringContaining('sluis approve ready'),
    });
  });

  it('never switches off the approval for the gate itself', () => {
    const listed = { ...context, withoutApproval: ['protectedEdit' as const] };

    expect(decide({ tool: 'Write', cwd: '/sluis', filePath: '/sluis/architecture.js' }, listed)).toEqual({
      allowed: false,
      reason: expect.stringContaining('protectedEdit is ignored in withoutApproval'),
    });
  });

  it('never loosens a rule that is never allowed', () => {
    const listed = { ...context, withoutApproval: ['handoff' as const, 'ready' as const, 'forcePush' as const] };

    expect(decide(bash('gh pr merge 12'), listed).allowed).toBe(false);
    expect(decide(bash('git push origin main', '/other'), listed).allowed).toBe(false);
  });
});
