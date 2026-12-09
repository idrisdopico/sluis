const KEY = /[A-Za-z][A-Za-z0-9]+-\d+/g;

// A pasted ticket link names its key last (`/browse/ABC-1`, `?selectedIssue=ABC-1`).
export function ticketFromPaste(text: string): string | undefined {
  const keys = text.trim().match(KEY);
  return keys?.at(-1)?.toUpperCase();
}
