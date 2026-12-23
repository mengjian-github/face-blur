// Face Blur API routes, served by worker.mjs before the static assets.
// Routes: /api/auth/config|google/start|google/callback|me|logout,
// /api/pay/checkout|return|webhook|plan|portal, /api/_site/contact.
const SESSION_COOKIE = "fb_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STRIPE_API = "https://api.stripe.com/v1";

const TIER_LIMITS = {
  free: { tier: "free", photosPerBatch: 5, reviewGrid: false, csvManifest: false },
  pro: { tier: "pro", photosPerBatch: 200, reviewGrid: true, csvManifest: true },
  studio: { tier: "studio", photosPerBatch: 1000, reviewGrid: true, csvManifest: true },
};

const TIER_PRICE = {
  pro: { monthly: 900, annual: 9000, tier: "pro" },
  studio: { monthly: 2400, annual: 24000, tier: "studio" },
};

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
const wantsBrowser = (request) => /text\/html/i.test(request.headers.get("Accept") ?? "");
const notReadyPayload = { ready: false, error: "google_auth_not_configured", message: "Google sign-in is not configured yet." };
const stripeReady = (env) => Boolean(env.PAYMENT_SECRET_KEY);

function now() { return Date.now(); }

async function hashIp(ip, salt) {
  const data = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function parseCookies(request) {
  const out = {};
  const header = request.headers.get("Cookie") ?? "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

async function readSession(request, env) {
  const id = parseCookies(request)[SESSION_COOKIE];
  if (!id || !env.DB) return null;
  try {
    const row = await env.DB.prepare("SELECT id, email, user_key FROM shipsite_auth_sessions WHERE id = ? AND expires_at > ?")
      .bind(id, now()).first();
    return row ?? null;
  } catch { return null; }
}

function sessionCookie(id, maxAgeSeconds) {
  const parts = [`${SESSION_COOKIE}=${id}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  return parts.join("; ");
}

async function stripeCall(env, path, params) {
  const body = params ? new URLSearchParams(params).toString() : undefined;
  const res = await fetch(`${STRIPE_API}${path}`, {
    method: params ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${env.PAYMENT_SECRET_KEY}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// ---- Stripe webhook signature verification (v1 scheme) -------------------
async function verifyStripeSignature(payload, header, secret) {
  if (!header || !secret) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=").map((s, i) => i ? s.trim() : s.trim())));
  const timestamp = parts["t"];
  const signature = parts["v1"];
  if (!timestamp || !signature) return false;
  if (Math.abs(now() / 1000 - Number(timestamp)) > 60 * 10) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return expected === signature;
}

async function handleAuth(request, url, env) {
  const path = url.pathname;
  const browser = wantsBrowser(request);

  if (path === "/api/auth/config") {
    const ready = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
    return json({ ready, provider: ready ? "google" : null });
  }

  if (path === "/api/auth/google/start") {
    if (!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)) {
      if (browser) return Response.redirect(`${url.origin}/?sign_in=google_auth_not_configured`, 302);
      return json(notReadyPayload, 409, { "Cache-Control": "no-store" });
    }
    const state = crypto.randomUUID();
    if (env.DB) {
      await env.DB.prepare("INSERT INTO shipsite_oauth_states (state, created_at) VALUES (?, ?)").bind(state, now()).run();
    }
    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.searchParams.set("client_id", env.GOOGLE_CLIENT_ID);
    auth.searchParams.set("redirect_uri", `${url.origin}/api/auth/google/callback`);
    auth.searchParams.set("response_type", "code");
    auth.searchParams.set("scope", "openid email");
    auth.searchParams.set("state", state);
    return Response.redirect(auth.href, 302);
  }

  if (path === "/api/auth/google/callback") {
    if (!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)) {
      if (browser) return Response.redirect(`${url.origin}/?sign_in=google_auth_not_configured`, 302);
      return json(notReadyPayload, 409);
    }
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return Response.redirect(`${url.origin}/?sign_in=sign_in_failed`, 302);
    if (env.DB) {
      const known = await env.DB.prepare("DELETE FROM shipsite_oauth_states WHERE state = ? RETURNING state").bind(state).first();
      if (!known) return Response.redirect(`${url.origin}/?sign_in=sign_in_failed`, 302);
    }
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
        redirect_uri: `${url.origin}/api/auth/google/callback`, grant_type: "authorization_code",
      }).toString(),
    });
    const token = await tokenRes.json().catch(() => ({}));
    if (!token.id_token) return Response.redirect(`${url.origin}/?sign_in=sign_in_failed`, 302);
    const claimsPart = token.id_token.split(".")[1];
    let claims = {};
    try { claims = JSON.parse(atob(claimsPart.replace(/-/g, "+").replace(/_/g, "/"))); } catch {}
    const email = String(claims.email ?? "");
    const sub = String(claims.sub ?? "");
    if (!email) return Response.redirect(`${url.origin}/?sign_in=sign_in_failed`, 302);
    const sessionId = crypto.randomUUID();
    const userKey = `google:${sub || email}`;
    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO shipsite_auth_sessions (id, user_key, email, google_sub, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(sessionId, userKey, email, sub, now(), now() + SESSION_TTL_MS).run();
    }
    return new Response(null, {
      status: 302,
      headers: { Location: `${url.origin}/?signed_in=1`, "Set-Cookie": sessionCookie(sessionId, SESSION_TTL_MS / 1000) },
    });
  }

  if (path === "/api/auth/me") {
    const session = await readSession(request, env);
    return json(session
      ? { signed_in: true, email: session.email }
      : { signed_in: false, email: null });
  }

  if (path === "/api/auth/logout") {
    const id = parseCookies(request)[SESSION_COOKIE];
    if (id && env.DB) {
      try { await env.DB.prepare("DELETE FROM shipsite_auth_sessions WHERE id = ?").bind(id).run(); } catch {}
    }
    return json({ signed_out: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }

  return null;
}

async function currentTier(request, env) {
  const session = await readSession(request, env);
  if (!session || !env.DB) return { tier: "free", session: null };
  const row = await env.DB.prepare(
    "SELECT tier FROM shipsite_orders WHERE user_key = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1"
  ).bind(session.user_key).first().catch(() => null);
  return { tier: row?.tier && TIER_LIMITS[row.tier] ? row.tier : "free", session };
}

async function handlePay(request, url, env) {
  const path = url.pathname;

  if (path === "/api/pay/plan") {
    const { tier, session } = await currentTier(request, env);
    const limits = TIER_LIMITS[tier] ?? TIER_LIMITS.free;
    return json({
      ready: true,
      tier: limits.tier,
      signed_in: Boolean(session),
      email: session?.email ?? null,
      photos_per_batch: limits.photosPerBatch,
      review_grid: limits.reviewGrid,
      csv_manifest: limits.csvManifest,
    });
  }

  if (path === "/api/pay/checkout") {
    if (!stripeReady(env)) {
      return json({ url: null, error: "stripe_not_connected", message: "Checkout is not connected yet." }, 503);
    }
    const plan = url.searchParams.get("plan") ?? "";
    const period = url.searchParams.get("period") === "annual" ? "annual" : "monthly";
    const spec = TIER_PRICE[plan];
    if (!spec) return json({ url: null, error: "unknown_plan", message: "Unknown plan." }, 400);
    const amount = spec[period];
    const session = await readSession(request, env);
    const orderId = crypto.randomUUID();
    if (env.DB) {
      await env.DB.prepare(
        "INSERT INTO shipsite_orders (id, user_key, email, tier, period, mode, provider, status, amount_usd, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
      ).bind(orderId, session?.user_key ?? null, session?.email ?? null, spec.tier, period,
        env.PAYMENT_SECRET_KEY?.startsWith("sk_live_") || env.PAYMENT_SECRET_KEY?.startsWith("rk_live_") ? "live" : "test",
        "stripe", amount / 100, now(), now()).run();
    }
    const params = {
      mode: "subscription",
      "line_items[0][quantity]": "1",
      "line_items[0][price_data][currency]": "usd",
      "line_items[0][price_data][unit_amount]": String(amount),
      "line_items[0][price_data][recurring][interval]": period === "annual" ? "year" : "month",
      "line_items[0][price_data][product_data][name]": `Face Blur ${spec.tier === "pro" ? "Pro" : "Studio"} (${period})`,
      client_reference_id: orderId,
      "metadata[order_id]": orderId,
      "metadata[tier]": spec.tier,
      "metadata[period]": period,
      success_url: `${url.origin}/api/pay/return?order_id=${orderId}&plan=${spec.tier}`,
      cancel_url: `${url.origin}/pricing/?checkout=cancelled`,
    };
    if (session?.email) params.customer_email = session.email;
    const { status, data } = await stripeCall(env, "/checkout/sessions", params);
    if (status !== 200 || !data.url) {
      return json({ url: null, error: "checkout_failed", message: data?.error?.message ?? "Checkout failed." }, 502);
    }
    if (env.DB) {
      await env.DB.prepare("UPDATE shipsite_orders SET provider_order_id = ?, updated_at = ? WHERE id = ?")
        .bind(data.id, now(), orderId).run();
    }
    return json({ url: data.url, error: null, order_id: orderId });
  }

  if (path === "/api/pay/return") {
    if (!stripeReady(env)) return json({ status: "pending", error: "stripe_not_connected" }, 503);
    const orderId = url.searchParams.get("order_id") ?? "";
    const requestedTier = url.searchParams.get("plan") ?? "";
    if (!orderId || !env.DB) return json({ status: "pending", error: "missing_order" }, 400);
    const order = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE id = ?").bind(orderId).first();
    if (!order) return json({ status: "pending", error: "missing_order" }, 404);
    if (order.status === "active") return json({ status: "paid", tier: order.tier });
    const providerOrderId = order.provider_order_id;
    if (!providerOrderId) return json({ status: "pending", tier: order.tier });
    const { status, data } = await stripeCall(env, `/checkout/sessions/${encodeURIComponent(providerOrderId)}`);
    if (status !== 200) return json({ status: "pending", tier: order.tier });
    const paid = data.payment_status === "paid" || data.payment_status === "no_payment_required";
    if (!paid || (data.metadata?.order_id && data.metadata.order_id !== orderId)) {
      return json({ status: "pending", tier: order.tier });
    }
    const tier = data.metadata?.tier && TIER_LIMITS[data.metadata.tier] ? data.metadata.tier : order.tier;
    await env.DB.prepare("UPDATE shipsite_orders SET status = 'active', tier = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
      .bind(tier, now(), orderId).run();
    return json({ status: "paid", tier: tier === requestedTier ? tier : tier });
  }

  if (path === "/api/pay/webhook") {
    const raw = await request.text();
    const secret = env.STRIPE_WEBHOOK_SECRET;
    const okSig = await verifyStripeSignature(raw, request.headers.get("Stripe-Signature") ?? "", secret);
    if (!okSig) return json({ received: false, error: "bad_signature" }, 400);
    let event;
    try { event = JSON.parse(raw); } catch { return json({ received: false, error: "bad_payload" }, 400); }
    const type = String(event?.type ?? "");
    const object = event?.data?.object ?? {};
    if (env.DB && type === "checkout.session.completed" && object.id) {
      const orderId = object.client_reference_id ?? object.metadata?.order_id ?? "";
      if (orderId) {
        const tier = object.metadata?.tier && TIER_LIMITS[object.metadata.tier] ? object.metadata.tier : null;
        if (tier) {
          await env.DB.prepare(
            "INSERT INTO shipsite_orders (id, tier, period, mode, provider, provider_order_id, amount_usd, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'stripe', ?, ?, 'active', ?, ?) ON CONFLICT(id) DO UPDATE SET status = 'active', updated_at = excluded.updated_at"
          ).bind(orderId, tier, object.metadata?.period ?? "monthly",
            String(env.PAYMENT_SECRET_KEY ?? "").startsWith("sk_live_") ? "live" : "test", object.id,
            (object.amount_total ?? 0) / 100, now(), now()).run();
        }
      }
    }
    if (env.DB && type === "customer.subscription.deleted" && object.id) {
      await env.DB.prepare("UPDATE shipsite_orders SET status = 'canceled', updated_at = ? WHERE provider_order_id = ? AND status = 'active'")
        .bind(now(), object.id).run();
    }
    return json({ received: true });
  }

  if (path === "/api/pay/portal") {
    if (!stripeReady(env)) return json({ url: null, error: "stripe_not_connected", message: "Billing portal is not connected yet." }, 503);
    const { session, tier } = await currentTier(request, env);
    if (!session) return json({ url: null, error: "auth_required", message: "Sign in to manage billing." }, 401);
    const { status, data } = await stripeCall(env, "/billing_portal/sessions", {
      customer: session.user_key,
      return_url: `${url.origin}/pricing/`,
    });
    if (status !== 200 || !data.url) {
      return json({ url: null, error: "portal_failed", message: data?.error?.message ?? "Could not open billing portal." }, 502);
    }
    return json({ url: data.url, tier });
  }

  return null;
}

async function handleContact(request, url, env) {
  if (request.method !== "POST") return json({ stored: false, error: "method_not_allowed" }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ stored: false, error: "bad_request" }, 400); }
  const email = String(body?.email ?? "").trim();
  const message = String(body?.message ?? "").trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ stored: false, error: "invalid_email" }, 400);
  if (!message || message.length > 5000) return json({ stored: false, error: "invalid_message" }, 400);
  if (!env.DB) return json({ stored: false, error: "storage_unavailable" }, 503);
  const ipHash = await hashIp(request.headers.get("CF-Connecting-IP") ?? "", env.NEXT_PUBLIC_SITE_URL ?? "face-blur");
  const minute = Math.floor(now() / 60000);
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM shipsite_contact_messages WHERE ip_hash = ? AND created_at > ?"
  ).bind(ipHash, (minute - 1) * 60000).first().catch(() => ({ n: 0 }));
  if ((recent?.n ?? 0) >= 5) return json({ stored: false, error: "rate_limited" }, 429);
  await env.DB.prepare(
    "INSERT INTO shipsite_contact_messages (email, message, path, ip_hash, created_at) VALUES (?, ?, ?, ?, ?)"
  ).bind(email.slice(0, 200), message, String(body?.path ?? url.pathname).slice(0, 200), ipHash, now()).run();
  return json({ stored: true, error: null });
}

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/_site/contact") return handleContact(request, url, env);
  if (path === "/api/_site/events") {
    // Aggregate-mode sink for the kit's analytics beacon: accepted, no storage.
    return json({ received: true });
  }
  if (path.startsWith("/api/auth/")) return handleAuth(request, url, env);
  if (path.startsWith("/api/pay/")) return handlePay(request, url, env);
  return json({ error: "not_found", message: "Unknown API route." }, 404);
}
