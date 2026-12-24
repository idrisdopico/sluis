// `--details <text>` anywhere in the arguments: the text is one argument, line breaks and all.
export function detailsOption(args: string[]): { rest: string[]; details?: string } {
  const at = args.indexOf('--details');
  if (at === -1 || at === args.length - 1) return { rest: args.filter(arg => arg !== '--details') };
  return { rest: [...args.slice(0, at), ...args.slice(at + 2)], details: args[at + 1] };
}
