const FIELDS = /^(input|textarea|select)$/i;
/** The ARIA roles of things one types into. The first word of a `role` counts. */
const TEXT_ROLES = /^\s*(textbox|searchbox|combobox)(\s|$)/i;

/** What is read of a node of the path; a window or a document has none of it. */
type PathNode = Partial<Pick<HTMLElement, "tagName" | "isContentEditable" | "getAttribute" | "shadowRoot" | "parentNode">> & {
  readonly host?: Node;
};

/** The target and all it is in, innermost first, out through shadow roots. */
function pathOf(target: EventTarget | Event | null): readonly PathNode[] {
  if (target && "composedPath" in target) {
    const path = target.composedPath();
    // (empty once the event has been handed round)
    return path.length ? (path as PathNode[]) : pathOf(target.target);
  }
  const path: PathNode[] = [];
  for (let node = target as PathNode | null | undefined; node; node = (node.parentNode ?? node.host) as PathNode | undefined) path.push(node);
  return path;
}

/**
 * Whether a key pressed there is typed into a field, also one in a shadow root. Give it the event: its
 * target alone is, for a listener outside, the element that holds the shadow root and not the field.
 *
 * A closed shadow root cannot be looked into, so its element counts as a field, except the one the
 * event is being listened to on.
 */
export const isEditableKeyboardTarget = (target: EventTarget | Event | null): boolean => {
  const path = pathOf(target);
  const [first] = path;
  if (!first) return false;
  const listener = target && "currentTarget" in target ? target.currentTarget : null;
  if (first.isContentEditable || (first.tagName?.includes("-") && first.shadowRoot === null && first !== listener)) return true;
  /** The nearest `contenteditable` decides: `"false"` makes an island in an editable text. */
  let isDecided = false;
  return path.some((node) => {
    if (FIELDS.test(node.tagName ?? "") || TEXT_ROLES.test(node.getAttribute?.("role") ?? "")) return true;
    const editable = node.getAttribute?.("contenteditable")?.toLowerCase();
    if (isDecided || editable == null || !/^(true|false|plaintext-only|)$/.test(editable)) return false;
    isDecided = true;
    return editable !== "false";
  });
};
