export type WindowManager = {
  focusWorkspace: (name: string) => void;
  workspaces: () => string[];
  closeWorkspace: (name: string) => number;
};
