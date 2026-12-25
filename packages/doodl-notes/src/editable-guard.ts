/**
 * Which elements a person types into: what the notes never read (`text-flow.ts`) and where no shortcut acts (`keys.ts`, and
 * the idle loader's toggle key in `lazy-core.ts`).
 */

/** Form controls whose own content is what a person typed or chose. */
const CONTROL_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT", "OPTION", "OPTGROUP", "DATALIST"]);
/** Is this element a form control (or part of one)? */
export const isFormControl = (element: Element): boolean => CONTROL_TAGS.has(element.tagName.toUpperCase());

/** Does this element itself start an editable region? */
export function isEditableHost(element: Element): boolean {
  const editable = element.getAttribute("contenteditable");
  return editable !== null && editable.toLowerCase() !== "false";
}

/**
 * Is this element inside an editable region (`contenteditable`, on itself or
 * an ancestor, or a document in `designMode`)? What a person typed there must
 * not be read.
 */
export function isEditableRegion(element: Element): boolean {
  if (element.ownerDocument.designMode === "on") return true;
  if ((element as HTMLElement).isContentEditable === true) return true;
  for (let node: Element | null = element; node; node = node.parentElement) if (isEditableHost(node)) return true;
  return false;
}

const NON_TEXT_INPUTS = new Set(["button", "checkbox", "radio", "submit", "reset", "image", "file", "range", "color"]);
const TEXT_ROLES = new Set(["textbox", "searchbox", "combobox"]);

/**
 * An element a person types into. `strict` also counts the inputs that are not typed into (a checkbox, a button
 * input): for the keys that act on a bare letter. The toggle leaves only real text fields alone.
 */
export function isEditable(target: unknown, strict = true): boolean {
  // A text node is judged by the element it sits in.
  const element = target instanceof Element ? target : (target as Node | null | undefined)?.parentElement;
  if (!element) return false;
  if (element.localName === "input") {
    return strict || !NON_TEXT_INPUTS.has(((element as HTMLInputElement).type || "text").toLowerCase());
  }
  if (isFormControl(element) || isEditableRegion(element)) return true;
  if (TEXT_ROLES.has((element.getAttribute("role") ?? "").toLowerCase())) return true;
  // A custom element that holds the focus while its insides are hidden (a closed shadow root) may well be a field. The
  // focus is followed into open shadow roots, so a closed one inside an open root counts too.
  return element.localName.includes("-") && element.shadowRoot === null && deepActive() === element;
}

/** The element that has the focus, followed into open shadow roots. */
export function deepActive(): Element | null {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}
