import type { PageSection } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import BlurTool from "./BlurTool";
import RichText from "./RichText";
import { uiStringsFor } from "../../lib/ui-strings";

// The home page: one-line title and the working editor on the graphite stage
// band, the sections below answering the questions visitors ask in order, and
// the last block back at the tool.

type Props = {
  content: {
    title?: string;
    h1: string;
    heroText: string;
    ctas: { label: string; href: string; product?: string }[];
    sections: PageSection[];
    faq?: { question: string; answer: string }[];
  };
  config: SiteConfig;
};

function SectionBody({ s }: { s: PageSection }) {
  const table = s.table as
    | { columns?: string[]; rows?: { label?: string; cells?: string[] }[] }
    | undefined;
  return (
    <>
      {s.body ? <p className="lede"><RichText text={s.body} /></p> : null}
      {s.steps && s.steps.length > 0 ? (
        <ol className="step-list">
          {s.steps.map((step) => (
            <li key={step.title}>
              <span className="step-num" aria-hidden="true">
                {step.title.match(/^\d+/)?.[0] ?? ""}
              </span>
              <div>
                <h3>{step.title.replace(/^\d+\.\s*/, "")}</h3>
                <p><RichText text={step.body} /></p>
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      {s.items && s.items.length > 0 ? (
        <div className={s.items.length > 3 ? "grid-3" : "grid-3"}>
          {s.items.map((item) => (
            <div className="card" key={item.title}>
              <h3>{item.title}</h3>
              <p><RichText text={item.body} /></p>
            </div>
          ))}
        </div>
      ) : null}
      {table && table.rows && table.rows.length > 0 ? (
        <div className="table-wrap">
          <table className="data">
            {table.columns ? (
              <thead>
                <tr>
                  {table.columns.map((c, i) => (
                    <th key={i} scope="col" className={i > 0 ? "num" : undefined}>{c}</th>
                  ))}
                </tr>
              </thead>
            ) : null}
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.label !== undefined ? <th scope="row">{r.label}</th> : null}
                  {(r.cells ?? []).map((c, j) => (
                    <td key={j} className="num">{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </>
  );
}

export default function HomePage({ content, config }: Props) {
  const ui = uiStringsFor("en");
  const toolCta = content.ctas[0];
  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <div className="stage">
          <div className="shell hero">
            <h1>{content.h1}</h1>
            <p className="lede"><RichText text={content.heroText} /></p>
          </div>
          <div className="shell tool-zone" id="tool">
            <BlurTool ui={ui} />
          </div>
        </div>

        {content.sections.map((s, i) => (
          <section className={i % 2 === 1 ? "section alt" : "section"} key={s.id} id={s.id}>
            <div className="shell">
              <h2>{s.title}</h2>
              <SectionBody s={s} />
            </div>
          </section>
        ))}

        {content.faq && content.faq.length > 0 ? (
          <section className="section alt" id="faq">
            <div className="shell">
              <h2>Questions people ask</h2>
              <div className="faq">
                {content.faq.map((f) => (
                  <details key={f.question}>
                    <summary>{f.question}</summary>
                    <div className="answer"><p><RichText text={f.answer} /></p></div>
                  </details>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        <section className="closing-band">
          <div className="shell">
            <h2>Ready when your photo is</h2>
            <p>Drop a photo, check every mask, export a clean file. Nothing leaves your device.</p>
            <a className="tool-link" href="#tool">{toolCta ? toolCta.label : "Blur faces now"}</a>
          </div>
        </section>
      </main>
      <SiteFooter config={config} />
    </>
  );
}
