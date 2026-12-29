"use client";

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

type AnalyticsTags = {
  ga4?: string;
  clarity?: string;
  gtm?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
};

/**
 * The site's own analytics loader (owner 2026-11-20): the platform never
 * injects analytics, so the rendered body mounts this once. It renders
 * nothing; in a production build only it reads analyticsTags from
 * lib/site-config.json (Shipsite keeps it current) and appends each vendor
 * tag to <head>. Every script address here is one of the vendors named
 * below — no other host is written in this file.
 */
export default function Analytics() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags) return;

    const add = (src: string, attrs: Record<string, string> = {}) => {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
      document.head.appendChild(script);
    };

    // Google Analytics 4
    if (typeof tags.ga4 === "string" && tags.ga4.trim()) {
      const w = window as GtagWindow;
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag() {
        w.dataLayer!.push(arguments);
      };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4.trim());
      add(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4.trim())}`);
    }

    // Microsoft Clarity
    if (typeof tags.clarity === "string" && tags.clarity.trim()) {
      const w = window as GtagWindow;
      w.clarity =
        w.clarity ||
        function (...args: unknown[]) {
          (w.clarity!.q = w.clarity!.q || []).push(args);
        };
      add(`https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity.trim())}`);
    }

    // Google Tag Manager
    if (typeof tags.gtm === "string" && tags.gtm.trim()) {
      const w = window as GtagWindow;
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      add(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm.trim())}`);
    }

    // Cloudflare Web Analytics beacon
    if (typeof tags.cloudflare === "string" && tags.cloudflare.trim()) {
      add("https://static.cloudflareinsights.com/beacon.min.js", {
        "data-cf-beacon": JSON.stringify({ token: tags.cloudflare.trim() }),
      });
    }

    // Plausible (self-hosted: the src and data-domain come from the config, never written here)
    if (tags.plausible?.src) {
      try {
        if (new URL(tags.plausible.src).protocol === "https:") {
          add(tags.plausible.src, { "data-domain": tags.plausible.domain ?? "" });
        }
      } catch {
        // invalid URL in the config: skip the tag
      }
    }
  }, []);

  return null;
}
