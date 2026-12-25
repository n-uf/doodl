/**
 * Making elements. The overlay lives in the page's own document (`mount` takes no other), so its parts use the global
 * `document` and `window`, and only when they are called: importing the package reads neither, so it can be imported on
 * a server. (Anchoring goes by the document of the element it is given, see `anchor.ts`.)
 */

/** Make an element with some properties and children (`className`, `textContent`, `onclick`, `hidden` and the like). */
export function el<T extends HTMLElement>(tag: string, props: Partial<T> = {}, ...children: Node[]): T {
  const element = Object.assign(document.createElement(tag) as T, props);
  element.append(...children);
  return element;
}

/** Set some attributes of an element (`role`, `aria-label` and the like; null takes one off), and give the element back. */
export function attrs<T extends Element>(element: T, map: Record<string, string | null>): T {
  for (const [name, value] of Object.entries(map)) {
    if (value === null) element.removeAttribute(name);
    else element.setAttribute(name, value);
  }
  return element;
}
