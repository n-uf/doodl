/** Those who listen, by the name of what they listen to. */
export interface Channels<TEvents> {
  /** Gives back the call that ends it. */
  on<TName extends keyof TEvents>(name: TName, listener: (event: TEvents[TName]) => void): () => void;
  emit<TName extends keyof TEvents>(name: TName, event: TEvents[TName]): void;
  clear(): void;
}

/**
 * Every listener is called on its own: one that throws does not stop the others or the document, and its
 * error is thrown again after them, where the page's or the process's error handling sees it. One that
 * was removed by an earlier listener of the same event is not called.
 */
export function createChannels<TEvents>(): Channels<TEvents> {
  const all = new Set<{ readonly name: keyof TEvents; readonly call: (event: never) => void }>();
  return {
    on(name, call) {
      const listener = { name, call };
      all.add(listener);
      return () => void all.delete(listener);
    },
    emit(name, event) {
      for (const listener of [...all]) {
        if (listener.name !== name || !all.has(listener)) continue;
        try {
          listener.call(event as never);
        } catch (error) {
          queueMicrotask(() => {
            throw error;
          });
        }
      }
    },
    clear: () => all.clear(),
  };
}
