import type { Rectangle } from 'electron';

type DisplayLike = { bounds: Rectangle; workArea: Rectangle };

// The strip the dock takes at the left of its screen: the page's 12 px edge, the 48 px dock
// and a gap before the window.
export const DOCK_ROOM = 12 + 48 + 8;

// Where a window goes to keep clear of the dock: just right of it, as wide as it was unless
// that runs past the screen's usable right edge. Undefined when it is clear already or is not
// on the dock's screen.
export function nudged(window: Rectangle, display: DisplayLike): Rectangle | undefined {
  const { bounds, workArea } = display;
  const centerX = window.x + window.width / 2;
  const centerY = window.y + window.height / 2;
  const onScreen =
    centerX >= bounds.x && centerX < bounds.x + bounds.width && centerY >= bounds.y && centerY < bounds.y + bounds.height;
  const left = bounds.x + DOCK_ROOM;
  if (!onScreen || window.x >= left) return undefined;
  const right = workArea.x + workArea.width;
  return { x: left, y: window.y, width: Math.min(window.width, right - left), height: window.height };
}
