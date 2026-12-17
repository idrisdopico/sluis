import { describe, expect, it } from 'vitest';

import { pullRequestFor, videoCount } from '../../src/adapters/pull-requests/github';

const listing = [
  {
    number: 1265,
    url: 'https://github.com/o/r/pull/1265',
    state: 'MERGED',
    isDraft: false,
    headRefName: 'fix/ABC-127-margins',
    headRefOid: 'e9693f3',
    body: '',
    comments: [],
    files: [],
    statusCheckRollup: [],
  },
  {
    number: 1270,
    url: 'https://github.com/o/r/pull/1270',
    state: 'OPEN',
    isDraft: true,
    headRefName: 'fix/ABC-127-follow-up',
    headRefOid: 'abc1234',
    body: 'Clips:\n\nhttps://github.com/user-attachments/assets/1f2e-33\n\n![shot](https://github.com/user-attachments/assets/4a5b-66)',
    comments: [{ body: '<video src="x.webm"></video>' }],
    files: [{ path: '.changeset/abc-127.md' }, { path: 'src/a.ts' }],
    statusCheckRollup: [
      { __typename: 'CheckRun', name: 'Path labels', status: 'COMPLETED', conclusion: 'CANCELLED' },
      { __typename: 'CheckRun', name: 'Path labels', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'Size labels', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'Size labels', status: 'COMPLETED', conclusion: 'CANCELLED' },
      { __typename: 'CheckRun', name: 'checks / fallow', status: 'IN_PROGRESS', conclusion: '' },
      { __typename: 'CheckRun', name: 'E2E testing / playwright', status: 'COMPLETED', conclusion: 'SKIPPED' },
      { __typename: 'CheckRun', name: 'title_check', status: 'COMPLETED', conclusion: 'FAILURE' },
      { __typename: 'StatusContext', context: 'e2e (on demand)', state: 'PENDING' },
      { __typename: 'StatusContext', context: 'alpha release', state: 'SUCCESS' },
    ],
  },
  { number: 1300, state: 'OPEN', headRefName: 'feat/ABC-1270-other', headRefOid: 'fff' },
];

describe('pullRequestFor', () => {
  it("takes the ticket's open PR over a merged one, and not a PR of a longer ticket number", () => {
    expect(pullRequestFor(listing, 'ABC-127')?.number).toBe(1270);
  });

  it("reads each check's latest result, skipping cancelled runs", () => {
    expect(pullRequestFor(listing, 'ABC-127')?.checks).toEqual([
      { name: 'Path labels', result: 'success' },
      { name: 'Size labels', result: 'success' },
      { name: 'checks / fallow', result: 'pending' },
      { name: 'E2E testing / playwright', result: 'success' },
      { name: 'title_check', result: 'failure' },
      { name: 'e2e (on demand)', result: 'pending' },
      { name: 'alpha release', result: 'success' },
    ]);
  });

  it('sees the changeset and counts the videos, not the image', () => {
    expect(pullRequestFor(listing, 'ABC-127')).toMatchObject({ changeset: true, videos: 2, draft: true, head: 'abc1234', state: 'open' });
  });

  it('finds nothing for a ticket without a PR, or for output that is not a list', () => {
    expect(pullRequestFor(listing, 'ABC-9')).toBeUndefined();
    expect(pullRequestFor({ message: 'Bad credentials' }, 'ABC-127')).toBeUndefined();
  });
});

describe('videoCount', () => {
  it('counts a bare attachment link, a video tag and a link to a video file', () => {
    expect(videoCount(['https://github.com/user-attachments/assets/ab-12', 'see <video src=a>', 'https://x.test/clip.mp4'])).toBe(3);
  });

  it('does not count an attachment inside markdown or an img tag', () => {
    expect(videoCount(['![a](https://github.com/user-attachments/assets/ab-12)', '<img src="https://github.com/user-attachments/assets/cd-34">'])).toBe(0);
  });
});
