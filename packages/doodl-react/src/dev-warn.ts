/**
 * A console warning for developers, once per `key`, off in a production build.
 */

const warned = new Set<string>();

export function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  let dev = true;
  try {
    dev = process.env.NODE_ENV !== "production";
  } catch {
    // no bundler defined it: a plain ES module in a browser, so development
  }
  if (!dev) return;
  warned.add(key);
  console.warn(`[doodl-react] ${message}`);
}
