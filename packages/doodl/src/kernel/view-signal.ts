/**
 * The event a view sends on its canvas when it alone becomes read-only, or can be changed again. The document
 * did not change, so it tells nobody; who works beside the view, as the text layer does, hears it here. (Internal.)
 */
export const READ_ONLY_CHANGE = "doodl:readonlychange";
