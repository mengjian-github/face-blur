import Link from "next/link";
import type { NativeRouteProps } from "./registry";
import { SiteFooter, SiteHeader } from "@/components/site/SiteChrome";
import RichText from "./RichText";

export default function FaceAnonymizerPage({ content, config }: NativeRouteProps) {
  const sections = content.sections ?? [];
  const primaryCta = content.ctas.find((cta) => cta.primary) ?? content.ctas[0];
  const secondaryCta = content.ctas.find((cta) => cta !== primaryCta);

  return (
    <div className="page-face-anonymizer">
      <SiteHeader config={config} />
      <main id="main">
        <article className="shell article">
          <header>
            <h1>{content.h1}</h1>
            <p className="lede">
              <RichText text={content.heroText} />
            </p>
            {content.ctas.length > 0 ? (
              <div className="cta-row">
                {content.ctas.map((cta, index) => (
                  <Link
                    key={`${cta.href}-${index}`}
                    href={cta.href}
                    className={cta.primary || (!content.ctas.some((c) => c.primary) && index === 0) ? "ss-primary" : "ss-secondary"}
                  >
                    {cta.label}
                  </Link>
                ))}
              </div>
            ) : null}
          </header>

          <div className="article-grid">
            <nav className="article-index" aria-label="On this page">
              <p className="eyebrow">On this page</p>
              <ol>
                {sections.map((section) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`}>{section.title}</a>
                  </li>
                ))}
              </ol>
            </nav>

            <div className="article-body">
              {sections.map((section) => (
                <section key={section.id} id={section.id}>
                  <h2>{section.title}</h2>
                  <p>
                    <RichText text={section.body} />
                  </p>
                  {section.items && section.items.length > 0 ? (
                    <ul>
                      {section.items.map((item, index) => (
                        <li key={`${section.id}-${index}`}>
                          <strong>{item.title}.</strong> <RichText text={item.body} />
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </section>
              ))}

              <div className="article-close">
                <p>
                  Ready to apply the mask yourself? The free editor opens in your browser with no upload and no account:{" "}
                  <Link href="/blur-faces-in-photos/">{primaryCta?.label ?? "Blur faces in photos"}</Link>.
                </p>
              </div>
            </div>

            <aside className="article-aside">
              <div className="aside-card">
                <h2>Try it on your own photo</h2>
                <p>Faces are covered on your device and the export leaves without their metadata.</p>
                {primaryCta ? (
                  <Link href={primaryCta.href} className="btn btn-primary btn-block">
                    {primaryCta.label}
                  </Link>
                ) : null}
                {secondaryCta ? (
                  <Link href={secondaryCta.href} className="btn btn-block">
                    {secondaryCta.label}
                  </Link>
                ) : null}
              </div>
            </aside>
          </div>
        </article>
      </main>
      <SiteFooter config={config} />
    </div>
  );
}
