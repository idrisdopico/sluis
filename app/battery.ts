export type Battery = { percent: number; charging: boolean };

// `pmset -g batt`. A Mac without a battery lists only its power source: no battery shown.
export function parseBattery(output: string): Battery | undefined {
  const match = /InternalBattery[^\n]*?\t(\d{1,3})%;\s*([a-z ]+);/i.exec(output);
  if (match === null) return undefined;
  const percent = Number(match[1]);
  if (!Number.isInteger(percent) || percent > 100) return undefined;
  const state = (match[2] ?? '').trim().toLowerCase();
  return { percent, charging: state === 'charging' || output.includes("'AC Power'") };
}
