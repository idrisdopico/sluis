export type TerminalLaunch = {
  dir: string;
  title: string;
  command: string;
  env: Record<string, string>;
};

export type Terminal = {
  openWindow: (launch: TerminalLaunch) => void;
};
