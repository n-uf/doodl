/** Make an element with some properties and children (`className`, `textContent`, `onclick`, `hidden` and the like). */
export function el<T extends HTMLElement>(doc: Document, tag: string, props: Partial<T> = {}, ...children: Node[]): T {
  const element = Object.assign(doc.createElement(tag) as T, props);
  element.append(...children);
  return element;
}
