"use client";

import { useState } from "react";
import type { PageSection, PageCta } from "../../lib/content";
import type { SiteConfig } from "../../lib/site-config";
import { SiteHeader, SiteFooter } from "../site/SiteChrome";
import RichText from "./RichText";
import LastUpdated from "./LastUpdated";

// A conventional pricing page: tiers side by side, a monthly/annual toggle
// (both sets stay in the HTML; the toggle only switches which shows), the
// comparison table, then the FAQ. The site launches free first, so paid plans
// stay on the page as "Coming soon" with nothing to buy today.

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
};

type Cta = { label: string; href: string; primary?: boolean };
const TIER_BY_TITLE: [RegExp, string][] = [
  [/^Pro.*yearly/i, "pro-annual"],
  [/^Studio.*yearly/i, "studio-annual"],
  [/^Pro/i, "pro"],
  [/^Studio/i, "studio"],
];

function tierForTitle(title: string): string | null {
  for (const [pattern, tier] of TIER_BY_TITLE) {
    if (pattern.test(title)) return tier;
  }
  return null;
}

function CheckoutButton({ title, label }: { title: string; label: string }) {
  const tier = tierForTitle(title);
  if (!tier) return null;
  return (
    <div style={{ marginTop: "auto", paddingTop: 18 }}>
      <a
        className="btn btn-primary btn-block ss-primary"
        href={`/api/pay/checkout?plan=${tier}`}
        data-shipsite-checkout
        data-product={tier}
      >
        {label}
      </a>
    </div>
  );
}

function PlanCard({ item, cta }: { item: { title: string; body: string }; cta?: Cta }) {
  const featured = /most popular/i.test(item.title) || /^Pro\b/i.test(item.title);
  const [name, ...rest] = item.title.split(" — ");
  return (
    <div className={featured ? "plan-card featured" : "plan-card"}>
      {featured ? <span className="plan-flag">Most popular</span> : null}
      <div className="plan-name">{name}</div>
      <p className="lede" style={{ marginTop: 10 }}><RichText text={rest.join(" — ") || item.body} /></p>
      <p style={{ color: "var(--text-muted)", fontSize: 15 }}>{renderCopy(item.body)}</p>
      {cta ? <CheckoutButton title={item.title} label={cta.label} /> : null}
    </div>
  );
}

export default function PricingPage({ content, config }: Props) {
  const [period, setPeriod] = useState<"month" | "year">("month");
  const plans = content.sections.find((s) => s.id === "plans");
  const items = plans?.items ?? [];
  const monthItems = items.filter((i) => !/yearly/i.test(i.title));
  const yearItems = items.filter((i) => /yearly/i.test(i.title));
  const compare = content.sections.find((s) => s.table);
  const table = compare?.table as
    | { columns?: string[]; rows?: { label?: string; cells?: string[] }[] }
    | undefined;
  const ctaFor = (title: string, periodName: string) =>
    content.ctas.find((c) => {
      const t = title.split(" — ")[0];
      const isYearlyCta = /yearly/i.test(c.label);
      if (/^Pro/.test(title) && /yearly/i.test(title)) return /^Get Pro yearly$/i.test(c.label);
      if (/^Studio/.test(title) && /yearly/i.test(title)) return /^Get Studio yearly$/i.test(c.label);
      if (/^Pro\b/.test(t)) return /^Get Pro$/i.test(c.label) && !isYearlyCta && periodName === "month";
      if (/^Studio\b/.test(t)) return /^Get Studio$/i.test(c.label) && !isYearlyCta && periodName === "month";
      return false;
    });

  return (
    <>
      <SiteHeader config={config} />
      <main id="main">
        <div className="shell doc" style={{ maxWidth: 1100 }}>
          <h1>{content.h1}</h1>
          <p className="lede">{renderCopy(content.heroText)}</p>

          {content.sections
            .filter((s) => !s.table && s.id !== "plans" && s.id !== "faq")
            .map((s) => (
              <section key={s.id} id={s.id}>
                <h2>{s.title}</h2>
                <p><RichText text={s.body} /></p>
              </section>
            ))}

          <section id="plans">
            <h2>Plans</h2>
            <div style={{ marginBlock: "18px 4px" }}>
              <div className="period-toggle" role="group" aria-label="Billing period">
                <button type="button" aria-pressed={period === "month"} onClick={() => setPeriod("month")}>
                  Monthly
                </button>
                <button type="button" aria-pressed={period === "year"} onClick={() => setPeriod("year")}>
                  Annual
                </button>
              </div>
            </div>
            <div className="plans-wrap" data-period={period}>
              <div className="plan-set plans-grid" data-period="month">
                {monthItems.map((item) => (
                  <PlanCard key={item.title} item={item} cta={ctaFor(item.title, "month")} />
                ))}
              </div>
              <div className="plan-set plans-grid" data-period="year">
                {yearItems.map((item) => (
                  <PlanCard key={item.title} item={item} cta={ctaFor(item.title, "year")} />
                ))}
              </div>
            </div>
          </section>

          {table?.rows ? (
            <section id={compare?.id ?? "comparison"}>
              <h2>What each plan includes</h2>
              <div className="table-wrap">
                <table className="compare">
                  <thead>
                    <tr>
                      {table.columns?.map((c, i) => (
                        <th key={i} scope="col" className={i > 0 ? "num" : undefined}>{c}</th>
                      ))}
                    </tr>
                  </thead>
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
            </section>
          ) : null}

          {content.faq && content.faq.length > 0 ? (
            <section id="faq">
              <h2>Billing questions</h2>
              <div className="faq">
                {content.faq.map((f) => (
                  <details key={f.question}>
                    <summary>{f.question}</summary>
                    <div className="answer"><p><RichText text={f.answer} /></p></div>
                  </details>
                ))}
              </div>
            </section>
          ) : null}
          <LastUpdated date={content.lastUpdated} />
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
