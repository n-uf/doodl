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
  /** Why drawings could not be read (`drawings` has those that could) */
  problem: ReadProblem | null;
  /** A drawing as it is stored now */
  readDrawing: (id: string) => Drawing | null;
  createDrawing: (name: string, content: DrawingContent) => { ok: true; drawing: Drawing; damagedKept: boolean } | Failed;
  /** `seen`: the drawing's `updatedAt` as the caller last read or wrote it */
  updateDrawing: (id: string, content: DrawingContent, seen: number) => { ok: true; drawing: Drawing } | Failed;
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
  // The store is the truth and this is its picture. It is read whole when another tab has written, or a write here found
  // it changed; a write of our own changes only its drawing, so an edit does not check the marks of all the others again.
  const [list, setList] = useState<ReturnType<typeof stored.readDrawings>>({ drawings: [], problem: null });
  const [openRequest, setOpenRequest] = useState<string | null>(null);
  const refresh = useCallback(() => setList(stored.readDrawings(studioStorage)), []);

  useEffect(() => {
    refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === stored.DRAWINGS_KEY || e.key === stored.OLD_DRAWINGS_KEY) refresh();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [refresh]);

  const actions = useMemo(() => {
    const show = (edit: (drawings: Drawing[]) => Drawing[]) => setList((l) => ({ ...l, drawings: edit(l.drawings) }));
    const refreshAfter = ({ reason }: Failed) => {
      if (reason !== "full" && reason !== "blocked") refresh();
    };
    return {
      readDrawing: (id: string) => stored.readDrawing(studioStorage, id),
      createDrawing: (name: string, content: DrawingContent) => {
        const now = Date.now();
        const id = `drawing-${now}-${Math.random().toString(36).slice(2, 8)}`; // two tabs can save in one millisecond
        const made = stored.createDrawing(studioStorage, { ...content, id, name }, now);
        if (!made.ok) refreshAfter(made);
        else if (made.damagedKept) refresh();
        else show((drawings) => [...drawings, made.drawing]);
        return made;
      },
      updateDrawing: (id: string, content: DrawingContent, seen: number) => {
        const written = stored.updateDrawing(studioStorage, id, content, seen);
        if (!written.ok) refreshAfter(written);
        else show((drawings) => drawings.map((d) => (d.id === id ? written.drawing : d)));
        return written;
      },
      renameDrawing: (id: string, name: string): Written => {
        if (!name.trim()) return { ok: true };
        const written = stored.renameDrawing(studioStorage, id, name.trim());
        if (!written.ok) refreshAfter(written);
        else show((drawings) => drawings.map((d) => (d.id === id ? { ...d, name: name.trim() } : d)));
        return written;
      },
      deleteDrawing: (id: string) => {
        const written = stored.deleteDrawing(studioStorage, id);
        if (!written.ok) refreshAfter(written);
        else show((drawings) => drawings.filter((d) => d.id !== id));
        return written;
      },
      restoreDrawing: (deleted: DeletedDrawing) => {
        const written = stored.restoreDrawing(studioStorage, deleted);
        refresh(); // its marks are read again anyway
        return written;
      },
      openDrawing: (id: string) => setOpenRequest(id),
      openRequestTaken: () => setOpenRequest(null),
    };
  }, [refresh]);

  const value = useMemo(() => ({ ...list, ...actions, openRequest }), [list, actions, openRequest]);
  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}
