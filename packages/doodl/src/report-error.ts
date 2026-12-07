/**
 * Errors a host's callback throws do not stop the core: they are re-thrown
 * asynchronously (`reportError`, else in their own `queueMicrotask`), so the
 * page's error handlers still see them, and the core goes on (ruling 14.2,
 * row 9: event listeners; the press hook follows the same rule).
 */
export function reportListenerError(error: unknown): void {
  if (typeof reportError === "function") reportError(error);
  else
    queueMicrotask(() => {
      throw error;
    });
}

/** Call the host's press hook; what it throws is reported, not passed on. */
export function callHostHook<E, P>(hook: ((event: E, point: P) => void) | undefined, event: E, point: P): void {
  try {
    hook?.(event, point);
  } catch (error) {
    reportListenerError(error);
  }
}
