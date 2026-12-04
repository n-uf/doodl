"use client";

/**
 * Hook for managing per-page PDF annotations state
 *
 * Provides:
 * - Per-page shape storage
 * - Export/import to JSON
 * - Flat shape access for compatibility
 * - Sync with external annotations (controlled mode)
 */

import type { DrawShape } from "@n-uf/doodl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  PageAnnotations,
  SerializedPageAnnotations,
  UsePdfAnnotationsReturn,
} from "../types";

/**
 * Serialize PageAnnotations Map to JSON-compatible object
 */
function serializeAnnotations(
  annotations: PageAnnotations
): SerializedPageAnnotations {
  const pages: SerializedPageAnnotations["pages"] = [];
  for (const [pageNumber, shapes] of annotations) {
    if (shapes.length > 0) {
      pages.push({ pageNumber, shapes });
    }
  }
  return { version: 1, pages };
}

/**
 * Deserialize JSON object to PageAnnotations Map
 */
function deserializeAnnotations(
  data: SerializedPageAnnotations
): PageAnnotations {
  const map = new Map<number, DrawShape[]>();
  for (const { pageNumber, shapes } of data.pages) {
    map.set(pageNumber, shapes);
  }
  return map;
}

/**
 * Hook for managing per-page PDF annotations
 *
 * @param initialAnnotations - Optional initial annotations
 * @returns Annotation state and manipulation functions
 *
 * @example
 * ```tsx
 * const {
 *   annotations,
 *   setPageAnnotations,
 *   getPageAnnotations,
 *   exportAnnotations,
 *   importAnnotations,
 * } = usePdfAnnotations();
 *
 * // Set shapes for page 1
 * setPageAnnotations(1, shapes);
 *
 * // Get shapes for page 2
 * const page2Shapes = getPageAnnotations(2);
 *
 * // Export to JSON
 * const json = exportAnnotations();
 * localStorage.setItem('annotations', json);
 *
 * // Import from JSON
 * importAnnotations(localStorage.getItem('annotations') ?? '');
 * ```
 */
export function usePdfAnnotations(
  initialAnnotations?: PageAnnotations
): UsePdfAnnotationsReturn {
  const [annotations, setAnnotations] = useState<PageAnnotations>(
    initialAnnotations ?? new Map()
  );

  // Track if we've already synced initial annotations to avoid re-syncing
  const hasSyncedRef = useRef(false);

  // Sync external annotations when they change (for async loading)
  // Only sync if we haven't received annotations before and now we have them
  useEffect(() => {
    if (initialAnnotations && initialAnnotations.size > 0 && !hasSyncedRef.current) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time sync from async-loaded initial data
      setAnnotations(initialAnnotations);
      hasSyncedRef.current = true;
    }
  }, [initialAnnotations]);

  const setPageAnnotations = useCallback(
    (page: number, shapes: DrawShape[]) => {
      setAnnotations((prev) => {
        const next = new Map(prev);
        if (shapes.length === 0) {
          next.delete(page);
        } else {
          next.set(page, shapes);
        }
        return next;
      });
    },
    []
  );

  // The readers derive from the state of this render, not from a ref that an
  // effect updates after it: a component that adds a mark sees it in the same
  // render. They change identity with `annotations` (and are stable between).
  const getPageAnnotations = useCallback(
    (page: number): DrawShape[] => annotations.get(page) ?? [],
    [annotations]
  );

  const clearAllAnnotations = useCallback(() => {
    setAnnotations(new Map());
  }, []);

  const allShapesFlat = useMemo((): DrawShape[] => {
    const all: DrawShape[] = [];
    for (const shapes of annotations.values()) {
      all.push(...shapes);
    }
    return all;
  }, [annotations]);

  // A copy, so a caller that sorts or pushes cannot change the memo
  const getAllShapesFlat = useCallback(
    (): DrawShape[] => allShapesFlat.slice(),
    [allShapesFlat]
  );

  const exportAnnotations = useCallback((): string => {
    const serialized = serializeAnnotations(annotations);
    return JSON.stringify(serialized);
  }, [annotations]);

  const importAnnotations = useCallback((json: string): boolean => {
    try {
      const parsed = JSON.parse(json) as SerializedPageAnnotations;
      if (parsed.version !== 1 || !Array.isArray(parsed.pages)) {
        console.warn("[usePdfAnnotations] Invalid annotation format");
        return false;
      }
      const deserialized = deserializeAnnotations(parsed);
      setAnnotations(deserialized);
      return true;
    } catch (error) {
      console.warn("[usePdfAnnotations] Failed to parse annotations:", error);
      return false;
    }
  }, []);

  return {
    annotations,
    setPageAnnotations,
    getPageAnnotations,
    clearAllAnnotations,
    getAllShapesFlat,
    exportAnnotations,
    importAnnotations,
  };
}

