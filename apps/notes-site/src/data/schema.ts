// Structured data (JSON-LD). Every page carries the n-uf Organization node itself, not only a reference to it.
import { LICENSE_URL, NPM_PACKAGES, ORG, PACKAGES_ON_NPM, REPO_URL, SITE_NAME, SITE_URL } from "./site.mjs";
import type { Question } from "./faq";
import { HOME, urlOf, type PageInfo } from "./pages";

const orgRef = { "@id": ORG["@id"] };

const webSite = {
  "@type": "WebSite",
  "@id": `${SITE_URL}/#website`,
  name: SITE_NAME,
  alternateName: ["doodl notes", "doodl-notes.n-uf.com"],
  url: urlOf("/"),
  description: HOME.description,
  publisher: orgRef,
};

/** No version or release date; the npm pages only once the packages are there. */
const software = {
  ...(PACKAGES_ON_NPM ? { sameAs: NPM_PACKAGES.map((name) => `https://www.npmjs.com/package/${name}`) } : {}),
  "@type": "SoftwareSourceCode",
  "@id": `${SITE_URL}/#software`,
  name: SITE_NAME,
  description: HOME.description,
  url: urlOf("/"),
  codeRepository: REPO_URL,
  programmingLanguage: "TypeScript",
  license: LICENSE_URL,
  author: orgRef,
};

const graph = (...nodes: object[]) => ({ "@context": "https://schema.org", "@graph": [...nodes, ORG] });

/** The home: the site, the software and the questions. */
export const homeSchema = (faq: readonly Question[]) => [
  graph(webSite, software),
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faq.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  },
];

/** An inner page: the page and its breadcrumb. */
export const pageSchema = (page: PageInfo, h1: string) => [
  graph(
    { "@type": "WebPage", "@id": `${urlOf(page.path)}#webpage`, url: urlOf(page.path), name: h1, description: page.description, inLanguage: "en", isPartOf: { "@id": webSite["@id"] }, about: { "@id": software["@id"] }, publisher: orgRef },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: urlOf("/") },
        { "@type": "ListItem", position: 2, name: page.label, item: urlOf(page.path) },
      ],
    },
    webSite,
    software,
  ),
];
