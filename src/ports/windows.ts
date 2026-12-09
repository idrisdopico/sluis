export type WindowManager = {
  focusWorkspace: (name: string) => void;
  workspaces: () => string[];
  windowCount: (name: string) => number;
  closeWorkspace: (name: string) => number;
};
