/** What a view and the parts beside it tell each other. (Internal: hosts see none of it.) */
import type { PageId } from "../contracts";

/**
 * The event a view sends on its canvas when its options changed what it is to the parts beside it: it alone became
 * read-only or can be changed again, or it shows another cursor. The document did not change, so it tells nobody;
 * who works beside the view, as the text layer does, hears it here.
 */
export const VIEW_CHANGE = "doodl:viewchange";

/**
 * What the effects of `effectsPlugin` have beside their contract: a view hears here that a page has to be painted,
 * because an animation began or was taken away. Nobody else does, and no entry of the ephemeral store is made for it.
 */
export interface RepaintSource {
  /** Gives back the call that ends it. */
  onRepaint(listener: (pageId: PageId) => void): () => void;
}
