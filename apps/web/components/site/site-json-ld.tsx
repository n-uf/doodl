import { SITE_URL } from "@/app/site";
import { loadPage } from "@/lib/content";
import { serializeJsonLd } from "@/lib/jsonld";

/** The home page's description (the reviewed copy): the WebSite's and the library's description in the structured data. */
const HOME_DESCRIPTION = loadPage("home.md").description;

/** n-uf, who makes doodl; the same node id on every n-uf site */
const ORG = { "@type": "Organization", "@id": "https://n-uf.com/#org", name: "n-uf", url: "https://n-uf.com", sameAs: ["https://github.com/n-uf"] };

/** Structured data (JSON-LD) for search engines and AI tools: this site, the library it shows, and n-uf. */
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "doodl", alternateName: ["DOODL", "doodl.n-uf.com"], url: `${SITE_URL}/`, description: HOME_DESCRIPTION, publisher: { "@id": ORG["@id"] } },
    {
      "@type": "SoftwareSourceCode",
      name: "doodl",
      description: HOME_DESCRIPTION,
      license: "https://github.com/n-uf/doodl/blob/main/LICENSE",
      version: "26.11.1",
      url: `${SITE_URL}/`,
      codeRepository: "https://github.com/n-uf/doodl",
      programmingLanguage: "TypeScript",
      runtimePlatform: "React",
      author: { "@id": ORG["@id"] },
    },
    ORG,
  ],
};

/** The site-wide JSON-LD: on the home and on the docs, compare and blog pages; the 404 and the private pages carry none. */
export function SiteJsonLd(): React.ReactElement {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(STRUCTURED_DATA) }} />;
}
