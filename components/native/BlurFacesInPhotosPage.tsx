"use client";

import type { PageSection, PageCta } from "../../lib/content";
import type { SiteConfig, Route } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import { Faq } from "../Layout";

// The long-form guide: an editorial column on a warm ground, a running index
// on the left, the prose in the middle, a sticky "Open the editor" aside on the
// right. The tool lives on the home page; this page links to it by name.

type Props = {
  route: Route;
  content: {
    title?: string;
    h1: string;
    heroText: string;
    ctas: PageCta[];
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

  return (
    <>
      <SiteHeader config={config} />
      <main id="main" className="article">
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
            <h1>{content.h1}</h1>
            <p className="lede">{renderCopy(content.heroText)}</p>

            {sections.map((s) => (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                <p>
                  <RichText text={s.body} />
                </p>
                {s.items && s.items.length > 0 ? (
                  <ul className="article-list">
                    {s.items.map((item) => (
                      <li key={item.title}>
                        <strong>{item.title}.</strong> <RichText text={item.body} />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}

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
          </aside>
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
