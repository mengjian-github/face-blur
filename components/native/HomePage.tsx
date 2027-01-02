import type { PageSection } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import HeroTool from "../HeroTool";
import RichText from "./RichText";
import LastUpdated from "./LastUpdated";
import { uiStringsFor } from "../../lib/ui-strings";
import { imageDerivatives } from "../../lib/images";

// The home page: one-line title and the working editor on the graphite stage
// band, the lede moved below the tool (the first screen is the tool), the
// sections below answering the questions visitors ask in order, and the last
// block back at the tool.

type Props = {
  content: {
    title?: string;
    h1: string;
    heroText: string;
    ctas: { label: string; href: string; product?: string }[];
    sections: PageSection[];
    faq?: { question: string; answer: string }[];
    lastUpdated?: string;
  };
  config: SiteConfig;
};

// Section media renders the image optimizer's derived avif/webp variants
// (w480/w960) through a <picture> element when a manifest entry exists and
// carries the original's intrinsic dimensions, so the column reserves its
// space before the pixels arrive and nothing below it shifts. Images without
// a manifest entry keep the plain lazy <img> as before.
function SectionImage({ src, alt }: { src: string; alt: string }) {
  const derived = imageDerivatives(src);
  if (!derived) return <img src={src} alt={alt} loading="lazy" />;
  return (
    <picture>
      {derived.sources.map((source) => (
        <source
          key={source.type}
          type={source.type}
          srcSet={source.srcSet}
          sizes="(max-width: 900px) 100vw, min(100vw - 64px, 1136px)"
        />
      ))}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        width={derived.width}
        height={derived.height}
      />
    </picture>
  );
}

function SectionBody({ s }: { s: PageSection }) {
  const table = s.table as
    | { columns?: string[]; rows?: { label?: string; cells?: string[] }[] }
    | undefined;
  const media = s.image as
    | { src?: string; alt?: string; caption?: string }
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
        <div className="grid-3">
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
      {media && media.src ? (
        <figure className="section-media">
          <SectionImage src={media.src} alt={media.alt ?? ""} />
          {media.caption ? <figcaption>{media.caption}</figcaption> : null}
        </figure>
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
        {/* One compact title above the workbench; the lede and every section
            follow below the tool (A1: nothing explanatory above the tool). */}
        <HeroTool content={content as Record<string, unknown>} ui={ui} />

        <section className="section" id="intro">
          <div className="shell">
            <p className="lede"><RichText text={content.heroText} /></p>
          </div>
        </section>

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
            {/* A6: the closing action uses the tool's own verb — it reads as
                the same action the workbench offers, not a new offer. */}
            <a className="tool-link" href="#tool">Choose a photo</a>
          </div>
        </section>
          <LastUpdated date={content.lastUpdated} />
      </main>
      <SiteFooter config={config} />
    </>
  );
}
