type Closable = { isDestroyed: () => boolean };

// An answer from AeroSpace can arrive after its window closed, as it does while the app quits.
// Touching a closed window throws, and the error dialog then blocks the quit.
export function live<T extends Closable>(window: T | undefined): T | undefined {
  return window !== undefined && !window.isDestroyed() ? window : undefined;
}
