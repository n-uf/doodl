/**
 * The highlight look of the studio and the live demos: the wavy marker in place of the library's crisp boxes. Made once,
 * here: a document takes another object for another look, and would repaint on every render.
 */

import type { RenderConfig } from "@n-uf/doodl";
import { organicMarker } from "@n-uf/doodl/shapes";

export const MARKER_RENDER_CONFIG: RenderConfig = { markupRenderer: organicMarker() };
