/**
 * The core's internals the multi-page tests use before the public API has them (engine stages 4 and 5).
 *
 * The page view, the annotation document and the input binder are internal to `@n-uf/doodl` until stage 6 and 8 put
 * them behind the facade and the React provider, so they are not in the package's exports. The
 * tests reach them by the source path, the same module instances `@n-uf/doodl` resolves to under
 * the `@n-uf/source` condition. Stage 8 replaces the core views with the provider and drops this file.
 */

export {
  createAnnotationDocument,
  type AnnotationDocument,
} from "../../../../doodl/src/document/annotation-document";
export { bindDocumentInput } from "../../../../doodl/src/document/input-binder";
export { createPageView, type PageView } from "../../../../doodl/src/page-view";
