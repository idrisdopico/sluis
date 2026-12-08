export type Repository = {
  currentBranch: (dir: string) => string | undefined;
  topLevel: (dir: string) => string | undefined;
  gitAlias: (dir: string, name: string) => string | undefined;
  pendingWork: (dir: string) => string[];
};
