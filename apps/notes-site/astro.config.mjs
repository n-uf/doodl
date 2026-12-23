// @ts-check
import { defineConfig } from "astro/config";
import { SITE_URL } from "./src/data/site.mjs";
import { lazyPhoneCss } from "./src/phone/lazy-css.mjs";
import { notesFragmentModule } from "./src/phone/share-link.mjs";

export default defineConfig({
  site: SITE_URL,
  trailingSlash: "always",
  build: { inlineStylesheets: "always", format: "directory" },
  devToolbar: { enabled: false },
  vite: { plugins: [lazyPhoneCss(), notesFragmentModule()] },
});
