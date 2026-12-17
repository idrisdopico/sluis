import { describe, expect, it } from 'vitest';

import { createPluginFlow, createdTicket, isVideo, pickWorktree, ticketFetchError } from '../src/adapters/flow/plugin';

describe('createPluginFlow', () => {
  const flow = createPluginFlow({
    artifactRoot: '/artifacts',
    handoffState: 'In Review',
  });

  it('maps each stage to its skill command', () => {
    expect(flow.startCommand('plan', 'ABC-1')).toBe('/flow:plan ABC-1');
    expect(flow.startCommand('build', 'ABC-1')).toBe('/flow:start ABC-1');
  });

  it('asks the start skill for a readiness check', () => {
    expect(flow.readinessCommand('ABC-1')).toBe('/flow:start ABC-1 check');
  });

  it('keeps artifacts per ticket', () => {
    expect(flow.artifactDir('ABC-1')).toBe('/artifacts/ABC-1');
  });

  it('recognises a transition to the hand-off state as a hand-off', () => {
    const script = ['python3', '/plugins/flow/scripts/jira.py'];

    expect(flow.handoffTicket([...script, 'transition', 'ABC-1', 'In Review'])).toBe('ABC-1');
    expect(flow.handoffTicket(['$J', 'transition', 'ABC-1', 'in review'])).toBe('ABC-1');
    expect(flow.handoffTicket(['$J', 'transition', 'ABC-1', 'In', 'Review'])).toBe('ABC-1');
    expect(flow.handoffTicket(['$J', 'transition', 'ABC-1', 'In', 'Review', '--quiet'])).toBe('ABC-1');
  });

  it('does not treat other tracker commands as a hand-off', () => {
    expect(flow.handoffTicket(['$J', 'transition', 'ABC-1', 'In Progress'])).toBeUndefined();
    expect(flow.handoffTicket(['$J', 'transitions', 'ABC-1'])).toBeUndefined();
    expect(flow.handoffTicket(['echo', 'transition', 'ABC-1', 'In Review'])).toBeUndefined();
  });
});

describe('ticketFetchError', () => {
  it('says plainly that a ticket does not exist', () => {
    expect(ticketFetchError('ABC-9', '{"error": "HTTP 404: Issue Does Not Exist", "status": 404}').message).toBe(
      'ABC-9 was not found in the tracker. Check the key.',
    );
  });

  it('points at the token when the tracker refuses access', () => {
    expect(ticketFetchError('ABC-9', '{"error": "HTTP 401", "status": 401}').message).toBe(
      'The tracker refused access to ABC-9 (HTTP 401). Check your token.',
    );
  });

  it('passes on any other tracker error, and copes with output that is not JSON', () => {
    expect(ticketFetchError('ABC-9', '{"error": "timed out"}').message).toBe(
      'Could not load ABC-9 from the tracker: timed out',
    );
    expect(ticketFetchError('ABC-9', 'Traceback ...').message).toBe('Could not load ABC-9 from the tracker.');
  });
});

describe('pickWorktree', () => {
  const listing = [
    'worktree /repo',
    'branch refs/heads/main',
    '',
    'worktree /repo/wt/abc-12',
    'branch refs/heads/feat/ABC-12-other',
    '',
    'worktree /repo/wt/abc-1',
    'branch refs/heads/fix/ABC-1-promo',
    '',
  ].join('\n');

  it('matches the ticket key as a whole, not as the start of a longer key', () => {
    expect(pickWorktree(listing, 'ABC-1')).toBe('/repo/wt/abc-1');
    expect(pickWorktree(listing, 'ABC-12')).toBe('/repo/wt/abc-12');
  });

  it('finds nothing for a ticket without a branch', () => {
    expect(pickWorktree(listing, 'ABC-123')).toBeUndefined();
    expect(pickWorktree(listing, 'BC-1')).toBeUndefined();
  });
});

describe('createdTicket', () => {
  it('reads the key and link that jira.py create prints', () => {
    expect(
      createdTicket('python3 "$J" create --file /tmp/ticket.json', '{\n  "key": "ABC-7",\n  "url": "https://tracker/browse/ABC-7"\n}\n'),
    ).toEqual({ ticket: 'ABC-7', url: 'https://tracker/browse/ABC-7' });
  });

  it('ignores other tracker commands and output without a key', () => {
    expect(createdTicket('python3 "$J" get ABC-7', '{"key": "ABC-7"}')).toBeUndefined();
    expect(createdTicket('echo create', '{"key": "ABC-7"}')).toBeUndefined();
    expect(createdTicket('python3 scripts/jira.py create --file x.json', 'Error: 400')).toBeUndefined();
  });
});

describe('isVideo', () => {
  it('counts a ticket attachment as a video by its type or its name, not a screenshot', () => {
    expect(isVideo({ filename: 'c01.webm', mimeType: 'application/octet-stream' })).toBe(true);
    expect(isVideo({ filename: 'proof', mimeType: 'video/mp4' })).toBe(true);
    expect(isVideo({ filename: 'shot.png', mimeType: 'image/png' })).toBe(false);
  });
});
