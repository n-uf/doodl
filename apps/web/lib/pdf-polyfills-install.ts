/** Import this before anything that loads pdf.js: it installs the built-ins older Safari lacks as the module runs. */
import { installPdfRuntimePolyfills } from "./pdf-runtime";

installPdfRuntimePolyfills();
