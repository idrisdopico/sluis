export type Repository = {
  currentBranch: (dir: string) => string | undefined;
  topLevel: (dir: string) => string | undefined;
  pendingWork: (dir: string) => string[];
};
