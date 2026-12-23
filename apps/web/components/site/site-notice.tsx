const REPO = "https://github.com/n-uf/doodl";

/**
 * The stability notice and the project links: a card in the sidebar (`menu`), so it is on every docs page without taking
 * space from the text, and the amber callout in the home's document. In the sidebar the flag is a line of its own.
 */
export function SiteNotice({ menu = false }: { menu?: boolean }): React.ReactElement {
  const flag = <strong className="ds-notice-flag">Not yet stable</strong>;
  const text = (
    <>
      doodl is young and still changing. Versions are dates (YY.M.R), not semantic versions, so any release may break
      things, including saved drawings. Pin an exact version and read the CHANGELOG before you upgrade.{" "}
      <a href={`${REPO}/blob/main/LICENSE`} rel="noopener" target="_blank">
        Licence: PolyForm Perimeter 1.0.1
      </a>{" "}
      (source-available).
    </>
  );
  return (
    <section className="ds-notice" aria-label="About this project">
      {menu ? (
        <>
          <p>{flag}</p>
          <p className="ds-notice-text">{text}</p>
        </>
      ) : (
        <p>
          {flag}: {text}
        </p>
      )}
      <ul className="ds-notice-links">
        <li>
          <a href={REPO} rel="noopener" target="_blank">
            GitHub
          </a>
        </li>
        <li>
          <a href="https://www.npmjs.com/package/@n-uf/doodl" rel="noopener" target="_blank">
            npm
          </a>
        </li>
        <li>
          <a href="https://n-uf.com" rel="noopener" target="_blank">
            n-uf
          </a>
        </li>
      </ul>
    </section>
  );
}
