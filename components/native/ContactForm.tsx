"use client";

import { useState } from "react";

// The contact page's form. Posts to this site's Worker, which stores the
// message in its own D1 database and answers whether it was kept.
export default function ContactForm() {
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setStatus("Sending…");
    try {
      const data = new FormData(form);
      const res = await fetch("/api/_site/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(data.get("email") ?? ""),
          message: String(data.get("message") ?? ""),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (res.ok && body.ok) {
        setStatus("Message received — I read every one and reply by email.");
        form.reset();
      } else {
        setStatus(
          body.error === "rate_limited"
            ? "Too many messages from this address just now — try again later."
            : "The message could not be stored. Please try again.",
        );
      }
    } catch {
      setStatus("The message could not be sent. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form data-shipsite-contact onSubmit={onSubmit}>
      <div className="field">
        <label htmlFor="contact-email">Your email</label>
        <input id="contact-email" name="email" type="email" required autoComplete="email" />
      </div>
      <div className="field">
        <label htmlFor="contact-message">Message</label>
        <textarea id="contact-message" name="message" required />
      </div>
      <button className="ss-primary" type="submit" disabled={busy} aria-busy={busy}>
        Send message
      </button>
      <p data-shipsite-status role="status" aria-live="polite" className="form-status">
        {status}
      </p>
    </form>
  );
}
