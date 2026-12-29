"use client";

import type { PageSection, PageCta } from "../../lib/content";
import type { SiteConfig, Route } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import { Faq, HeroTool as HeroToolBlock } from "../Layout";
import BlurTool from "./BlurTool";
import Link from "next/link";
import { uiStringsFor } from "../../lib/ui-strings";

// The long-form guide: the working editor on the stage band first (title, one
// tool hint, the tool), then an editorial column on a warm ground with a
// running index on the left, the prose in the middle, a sticky aside on the
// right. Answers sit below the tool, never above it.

type Props = {
  route: Route;
  content: {
    title?: string;
    h1: string;
    heroText: string;
    ctas: PageCta[];
    toolHint?: string;
    sections: PageSection[];
    faq?: { question: string; answer: string }[];
  };
  config: SiteConfig;
};

function RichText({ text }: { text: string }) {
  // Minimal inline markdown: **bold**, [label](href). No other syntax.
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return (
    <>
      {parts.map((part, i) => {
        const bold = /^\*\*[^*]+\*\*$/.test(part);
        if (bold) return <strong key={i}>{part.slice(2, -2)}</strong>;
        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
        if (link) {
          const [, label, href] = link;
          const external = href.startsWith("http");
          return (
            <a key={i} href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>
              {label}
            </a>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export default function BlurFacesInPhotosPage({ content, config }: Props) {
  const sections = content.sections ?? [];
  const faq = content.faq ?? [];
  const editorCta = content.ctas.find((c) => c.label.toLowerCase().includes("editor")) ?? content.ctas[0];
  const ui = uiStringsFor("en");

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <HeroToolBlock title={content.h1} id="tool" className="hero-tool">
          {content.toolHint ? <p className="tool-hint">{content.toolHint}</p> : null}
          <BlurTool ui={ui} />
        </HeroToolBlock>

        <div className="article">
        <div className="shell article-grid">
          <nav className="article-index" aria-label="On this page">
            <div className="index-title">On this page</div>
            <ul>
              {sections.map((s) => (
                <li key={s.id}>
                  <a href={`#${s.id}`}>{s.title}</a>
                </li>
              ))}
              {faq.length > 0 ? (
                <li>
                  <a href="#faq">Questions</a>
                </li>
              ) : null}
            </ul>
          </nav>

          <article className="article-body">
            <p className="lede">{renderCopy(content.heroText)}</p>

            {sections.map((s) => {
              const table = s.table as
                | { columns?: string[]; rows?: { label?: string; cells?: string[] }[] }
                | undefined;
              const media = s.image as
                | { src?: string; alt?: string; caption?: string }
                | undefined;
              return (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                {s.body ? (
                  <p>
                    <RichText text={s.body} />
                  </p>
                ) : null}
                {s.steps && s.steps.length > 0 ? (
                  <ol className="step-list">
                    {s.steps.map((step, i) => (
                      <li key={step.title}>
                        <span className="step-num" aria-hidden="true">{i + 1}</span>
                        <div>
                          <h3>{step.title.replace(/^\d+\.\s*/, "")}</h3>
                          <p><RichText text={step.body} /></p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
                {s.items && s.items.length > 0 ? (
                  <ul className="article-list">
                    {s.items.map((item) => (
                      <li key={item.title}>
                        <strong>{item.title}.</strong> <RichText text={item.body} />
                      </li>
                    ))}
                  </ul>
                ) : null}
                {table && table.rows && table.rows.length > 0 ? (
                  <div className="table-wrap">
                    <table className="data">
                      {table.columns ? (
                        <thead>
                          <tr>
                            {table.columns.map((c: string, i: number) => (
                              <th key={i} scope="col">{c}</th>
                            ))}
                          </tr>
                        </thead>
                      ) : null}
                      <tbody>
                        {table.rows.map((r: { label?: string; cells?: string[] }, i: number) => (
                          <tr key={i}>
                            {r.label !== undefined ? <th scope="row">{r.label}</th> : null}
                            {(r.cells ?? []).map((c: string, j: number) => (
                              <td key={j}>{c}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                {media && media.src ? (
                  <figure className="section-media">
                    <img src={media.src} alt={media.alt ?? ""} loading="lazy" />
                    {media.caption ? <figcaption>{media.caption}</figcaption> : null}
                  </figure>
                ) : null}
              </section>
              );
            })}

            {faq.length > 0 ? (
              <section id="faq">
                <h2>Questions</h2>
                <Faq items={faq} />
              </section>
            ) : null}

            <section className="article-close">
              <h2>Open the editor</h2>
              <p>
                The tool runs in your browser. Drop a photo, cover every face, and export a clean
                file.
              </p>
              <a className="btn btn-primary" href="/">
                {editorCta ? editorCta.label : "Open the editor"}
              </a>
            </section>
          </article>

          <aside className="article-aside">
            <div className="aside-card">
              <div className="aside-title">Open the editor</div>
              <p>Detect and cover every face locally, then export a clean full-resolution file.</p>
              <a className="btn btn-primary btn-block" href="/">
                {editorCta ? editorCta.label : "Open the editor"}
              </a>
              <p className="aside-note">No upload. No account needed.</p>
            </div>
            <div className="aside-card">
              <div className="aside-title">Blur, pixelate or opaque?</div>
              <p>
                Compare the methods and see what blurring alone leaves behind in our{" "}
                <Link href="/face-anonymizer/">face anonymizer guide</Link>.
              </p>
            </div>
          </aside>
        </div>
        </div>
      </main>
      <SiteFooter config={config} />
    </>
  );
}


function renderCopy(value: string) {
  const text = String(value ?? "");
  const chunks = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return chunks.map((chunk, index) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(chunk);
    if (bold) return <strong key={index}>{bold[1]}</strong>;
    const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(chunk);
    if (!link) return chunk;
    const label = link[1];
    const href = link[2];
    if (href.startsWith("https://")) {
      return <a key={index} href={href} data-prose-link="" rel="nofollow noopener" target="_blank">{label}</a>;
    }
    return <a key={index} href={href} data-prose-link="">{label}</a>;
  });
}
