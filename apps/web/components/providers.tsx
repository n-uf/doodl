"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import * as stored from "@/lib/drawings";
import type { DeletedDrawing, Drawing, DrawingContent, Failed, ReadProblem, Written } from "@/lib/drawings";
import { studioStorage } from "@/lib/preview-frame";

export type { Drawing } from "@/lib/drawings";

// =============================================================================
// TYPES
// =============================================================================

/** The saved drawings of this browser (lib/drawings.ts). Every write says whether it was kept, or why not. */
interface StudioContextValue {
  /** In the order they were saved; other tabs' changes show up by themselves */
  drawings: Drawing[];
  /** Why the list could not be read (it is empty then) */
  problem: ReadProblem | null;
  /** A drawing as it is stored now */
  readDrawing: (id: string) => Drawing | null;
  createDrawing: (name: string, content: DrawingContent) => { ok: true; id: string; updatedAt: number; damagedKept: boolean } | Failed;
  /** `seen`: the drawing's `updatedAt` as the caller last read or wrote it */
  updateDrawing: (id: string, content: DrawingContent, seen: number) => { ok: true; updatedAt: number } | Failed;
  /** An empty name changes nothing */
  renameDrawing: (id: string, name: string) => Written;
  /** `deleted` is what `restoreDrawing` puts back */
  deleteDrawing: (id: string) => { ok: true; deleted: DeletedDrawing } | Failed;
  restoreDrawing: (deleted: DeletedDrawing) => Written;
  /** Asks the studio to open a drawing: at once when it is on screen, else when it is shown next */
  openDrawing: (id: string) => void;
  /** For the studio: the drawing asked for, until it says it has taken the request */
  openRequest: string | null;
  openRequestTaken: () => void;
}

// =============================================================================
// CONTEXT
// =============================================================================

const StudioContext = createContext<StudioContextValue | null>(null);

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error("useStudio must be used within StudioProvider");
  return ctx;
}

// =============================================================================
// PROVIDER
// =============================================================================

export function StudioProvider({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  // The stored list is the truth and this is its picture: read again after each write here and in another tab.
  const [list, setList] = useState<ReturnType<typeof stored.readDrawings>>({ drawings: [], problem: null });
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const refresh = useCallback(() => setList(stored.readDrawings(studioStorage)), []);

  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === stored.DRAWINGS_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refresh]);

  const actions = useMemo(() => {
    const written = <T extends { ok: boolean }>(result: T): T => {
      refresh(); // after a failure too: another tab may have changed the list
      return result;
    };
    return {
      readDrawing: (id: string) => stored.readDrawings(studioStorage).drawings.find((d) => d.id === id) ?? null,
      createDrawing: (name: string, content: DrawingContent) => {
        const now = Date.now();
        const id = `drawing-${now}-${Math.random().toString(36).slice(2, 8)}`; // two tabs can save in one millisecond
        const made = written(stored.createDrawing(studioStorage, { ...content, id, name }, now));
        return made.ok ? { ...made, id } : made;
      },
      updateDrawing: (id: string, content: DrawingContent, seen: number) =>
        written(stored.updateDrawing(studioStorage, id, content, seen)),
      renameDrawing: (id: string, name: string): Written =>
        name.trim() ? written(stored.renameDrawing(studioStorage, id, name.trim())) : { ok: true },
      deleteDrawing: (id: string) => written(stored.deleteDrawing(studioStorage, id)),
      restoreDrawing: (deleted: DeletedDrawing) => written(stored.restoreDrawing(studioStorage, deleted)),
      openDrawing: (id: string) => setOpenRequest(id),
      openRequestTaken: () => setOpenRequest(null),
    };
  }, [refresh]);

  const value = useMemo(() => ({ ...list, ...actions, openRequest }), [list, actions, openRequest]);
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
