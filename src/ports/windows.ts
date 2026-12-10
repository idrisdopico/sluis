export type AppWindow = { id: string; workspace: string; app: string; title: string };

export type WindowManager = {
  focusWorkspace: (name: string) => void;
  focusWindow: (id: string) => void;
  workspaces: () => string[];
  focusedWorkspace: () => string;
  focusedWindow: () => string | undefined;
  windows: () => AppWindow[];
  windowCount: (name: string) => number;
  closeWorkspace: (name: string) => number;
};
