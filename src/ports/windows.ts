export type AppWindow = { id: string; workspace: string; app: string; title: string };

export type WindowManager = {
  focusWorkspace: (name: string) => void;
  focusWindow: (id: string) => void;
  workspaces: () => string[];
  focusedWorkspace: () => string;
  // One per monitor: AeroSpace shows a workspace on each screen.
  visibleWorkspaces: () => string[];
  focusedWindow: () => string | undefined;
  windows: () => AppWindow[];
  moveWindow: (id: string, workspace: string) => void;
  windowCount: (name: string) => number;
  closeWorkspace: (name: string) => number;
};
