"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";

/**
 * A drag that goes on wherever the pointer is on the page. `begin` starts it, with what each move does: it is
 * given how far the pointer is from where it was pressed.
 */
export function useDrag(): { readonly isDragging: boolean; readonly begin: (event: ReactMouseEvent, onMove: (dx: number, dy: number) => void) => void } {
  const [isDragging, setIsDragging] = useState(false);
  const end = useRef<(() => void) | null>(null);
  useEffect(() => () => end.current?.(), []);

  const begin = useCallback((event: ReactMouseEvent, onMove: (dx: number, dy: number) => void) => {
    event.preventDefault();
    event.stopPropagation();
    end.current?.();
    const { clientX, clientY } = event;
    const listeners = new AbortController();
    const { signal } = listeners;
    end.current = () => {
      listeners.abort();
      end.current = null;
      setIsDragging(false);
    };
    document.addEventListener("mousemove", (move) => onMove(move.clientX - clientX, move.clientY - clientY), { signal });
    document.addEventListener("mouseup", () => end.current?.(), { signal });
    setIsDragging(true);
  }, []);

  return { isDragging, begin };
}
