export type TerminalLaunch = {
  dir: string;
  title: string;
  command: string;
  env: Record<string, string>;
};

export type Terminal = {
  appName: string;
  openWindow: (launch: TerminalLaunch) => void;
};
