"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import type { SiteConfig } from "../../lib/site-config";
import { AccountArea } from "../AccountArea";
import { SiteEvents } from "../SiteEvents";

// The site's shared header and footer. The header renders the brand, one short
// row of nav links and the primary action on a graphite bar that continues into
// the page's stage band; on a phone the row folds into a menu button.

function isCurrent(pathname: string | null, href: string): boolean {
  const path = (pathname ?? "").replace(/\/+$/, "") || "/";
  const target = href.replace(/\/+$/, "") || "/";
  return path === target;
}

function NavLink({ href, label, onNavigate }: { href: string; label: string; onNavigate?: () => void }) {
  const pathname = usePathname();
  const current = isCurrent(pathname, href);
  return (
    <a href={href} aria-current={current ? "page" : undefined} onClick={onNavigate}>
      {label}
    </a>
  );
}

export function SiteHeader({ config }: { config: SiteConfig; currentPath?: string }) {
  const [open, setOpen] = useState(false);
  const nav = config.nav ?? [];
  const close = () => setOpen(false);
  // Every page renders this header, so this is the one mount of the analytics
  // kit: page_view, task_start/complete, export, cta_click and purchase reach
  // POST /api/_site/events from real visits.
  return (
    <>
      <SiteEvents />
      <header className="site-header">
      <div className="shell bar">
        <a className="brand" href="/" aria-label="Face Blur home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={config.brandLogo ?? "/brand/logo.svg"} alt="" width={30} height={30} />
          <span>Face Blur</span>
        </a>
        <nav className="nav-links" aria-label="Main">
          {nav.map((link) => (
            <NavLink key={link.href} href={link.href} label={link.label} />
          ))}
        </nav>
        <div className="header-end">
          <AccountArea />
          <a className="header-cta header-only" href="/">
            Blur a photo
          </a>
          <button
            type="button"
            className="menu-btn"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : "Menu"}
          </button>
        </div>
      </div>
      <nav id="mobile-menu" className={`mobile-menu${open ? " open" : ""}`} aria-label="Main menu">
        {nav.map((link) => (
          <NavLink key={link.href} href={link.href} label={link.label} onNavigate={close} />
        ))}
        <a href="/" onClick={close}>
          Blur a photo
        </a>
      </nav>
    </header>
    </>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  const groups = config.footerGroups ?? [];
  const note = config.footerNote ?? "";
  return (
    <footer className="site-footer">
      <div className="shell">
        <div className="groups">
          {groups.map((group) => (
            <div key={group.title}>
              <div className="group-title">{group.title}</div>
              <ul>
                {group.links.map((link) => (
                  <li key={link.href}>
                    <a href={link.href}>{link.label}</a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <p className="smallprint">
          © {new Date().getFullYear()} Face Blur. {note}
        </p>
      </div>
    </footer>
  );
}
