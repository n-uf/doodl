/**
 * Errors a host's callback throws do not stop the core: they are re-thrown
 * asynchronously (`reportError`, else in their own `queueMicrotask`), so the
 * page's error handlers still see them, and the core goes on (ruling 14.2,
 * row 9: event listeners).
 */
export function reportListenerError(error: unknown): void {
  if (typeof reportError === "function") reportError(error);
  else
    queueMicrotask(() => {
      throw error;
    });
}

/**
 * Call the host's press hook; true: it threw. What it throws is reported, and the
 * caller drops the press: the hook is a guard (it switches the tool or the
 * selection), so a broken one must not let the press draw with the wrong tool.
 */
export function hostHookThrew<E, P>(
  hook: ((event: E, point: P) => void) | undefined,
  event: E,
  point: P
): true | undefined {
  try {
    hook?.(event, point);
  } catch (error) {
    reportListenerError(error);
    return true;
  }
}
