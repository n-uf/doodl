// @ts-check
/**
 * Vite plugin (astro.config.mjs): the phone's stage brings its styles with its script, on the first click. Astro puts the
 * CSS of everything a page may ever import into the page itself; here it becomes a string in the script that needs it.
 */
const STAGE = /[\\/]phone-pocket[\\/]src[\\/]stage\.ts$/;
const PREFIX = "\0css-in-script:";

export const lazyPhoneCss = () => ({
  name: "phone-css-in-script",
  enforce: /** @type {const} */ ("pre"),
  /**
   * @this {any}
   * @param {string} id
   * @param {string | undefined} importer
   * @param {object} options
   */
  async resolveId(id, importer, options) {
    if (!id.endsWith(".css") || !importer || !STAGE.test(importer)) return;
    const found = await this.resolve(id, importer, { ...options, skipSelf: true });
    // (its name must not end in .css, or it would be taken for a style sheet)
    return found && `${PREFIX}${found.id}.js`;
  },
  /** @param {string} id */
  load(id) {
    if (!id.startsWith(PREFIX)) return;
    const file = JSON.stringify(`${id.slice(PREFIX.length, -".js".length)}?inline`);
    return `import css from ${file};\nconst style = document.createElement("style");\nstyle.textContent = css;\ndocument.head.append(style);`;
  },
});
