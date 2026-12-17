export type Repository = {
  currentBranch: (dir: string) => string | undefined;
  headCommit: (dir: string) => string | undefined;
  topLevel: (dir: string) => string | undefined;
  gitAlias: (dir: string, name: string) => string | undefined;
  pendingWork: (dir: string) => string[];
  // A worktree of `checkout` at `dir` on the latest default branch, with no branch of its own.
  // One that has changes is left as it is.
  freshDetachedWorktree: (checkout: string, dir: string) => void;
};
