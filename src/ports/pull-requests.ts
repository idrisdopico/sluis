export type CheckResult = 'success' | 'pending' | 'failure';

export type PullRequest = {
  number: number;
  url: string;
  state: 'open' | 'merged' | 'closed';
  draft: boolean;
  // The commit the checks below belong to.
  head: string;
  // Every check run and commit status on the head commit, by name: a re-run's last result counts.
  checks: { name: string; result: CheckResult }[];
  // It adds a changeset, so a release (/alpha) is part of proving it.
  changeset: boolean;
  // Videos in its description and comments.
  videos: number;
};

export type PullRequests = {
  forTicket: (ticket: string) => PullRequest | undefined;
  comment: (number: number, body: string) => void;
};
