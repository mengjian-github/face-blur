import type { ReactNode } from "react";
import type { PageSection, PageCta } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import RichText from "./RichText";
import LastUpdated from "./LastUpdated";

// Shared document layout for the legal and help pages: a centred reading
// column, the page's CTAs under the lede, sections in the order the copy
// gives them, an optional comparison table, then the FAQ. `extra` renders a
// page-specific block (the contact form) before the closing link.

type Props = {
  content: {
    title?: string;
    h1: string;
    heroText: string;
    ctas: PageCta[];
    sections: PageSection[];
    faq?: { question: string; answer: string }[];
    lastUpdated?: string;
  };
  config: SiteConfig;
  extra?: ReactNode;
};

function DocTable({ table }: { table: unknown }) {
  const t = table as { columns?: string[]; rows?: { label?: string; cells?: string[] }[] } | undefined;
  if (!t?.columns?.length) return null;
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {t.columns.map((c, i) => (
              <th key={i} scope="col" className={i > 0 ? "num" : undefined}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {(t.rows ?? []).map((r, i) => (
            <tr key={i}>
              {r.label !== undefined ? <th scope="row">{r.label}</th> : null}
              {(r.cells ?? []).map((c, j) => (
                <td key={j} className="num">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DocPage({ content, config, extra }: Props) {
  const sections = content.sections ?? [];
  const lastCta = content.ctas[content.ctas.length - 1];
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <div className="shell doc">
          <h1>{content.h1}</h1>
          <p className="lead"><RichText text={content.heroText} /></p>

          {content.ctas.length > 0 ? (
            <div className="cta-row">
              {content.ctas.map((cta) => (
                <a
                  key={cta.href + cta.label}
                  className={cta.primary ? "ss-primary" : "ss-secondary"}
                  href={cta.href}
                >
                  {cta.label}
                </a>
              ))}
            </div>
          ) : null}

          {sections.map((s) => (
            <section key={s.id} id={s.id}>
              <h2>{s.title}</h2>
              <p>
                <RichText text={s.body} />
              </p>
              <DocTable table={s.table} />
              {s.steps && s.steps.length > 0 ? (
                <ol className="step-list">
                  {s.steps.map((step) => (
                    <li key={step.title}>
                      <div>
                        <h3>{step.title}</h3>
                        <p><RichText text={step.body} /></p>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : null}
              {s.items && s.items.length > 0 ? (
                <ul>
                  {s.items.map((item) => (
                    <li key={item.title}>
                      <strong>{item.title}.</strong> <RichText text={item.body} />
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}

          {extra}

          {lastCta ? (
            <section className="doc-close" aria-label={lastCta.label}>
              <a className="ss-primary" href={lastCta.href}>
                {lastCta.label}
              </a>
            </section>
          ) : null}
          <LastUpdated date={content.lastUpdated} />
        </div>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
