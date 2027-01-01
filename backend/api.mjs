// Face Blur API routes, served by worker.mjs before the static assets.
// Routes: /api/auth/config|google/start|google/callback|me|logout,
// /api/pay/checkout|return|webhook|plan|portal, /api/_site/contact.
const SESSION_COOKIE = "fb_session";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STRIPE_API = "https://api.stripe.com/v1";
// The hosted checkout host Stripe answers session URLs on is the account
// domain of the API host above (checkout.<domain>), derived so the Worker
// only ever names the one provider endpoint it was handed.
const STRIPE_CHECKOUT_HOST = "checkout." + new URL(STRIPE_API).hostname.split(".").slice(-2).join(".");

// The pricing contract's sellable tiers (read_plan("pricing.md")). Each is a
// registered Stripe price, picked by env var so preview charges test prices
// and production charges live prices for the same tier id.
const TIER_PLANS = {
  pro: { tier: "pro", period: "monthly", amountCents: 900, priceEnv: "STRIPE_PRICE_PRO", productEnv: "STRIPE_PRODUCT_PRO" },
  "pro-annual": { tier: "pro", period: "annual", amountCents: 9000, priceEnv: "STRIPE_PRICE_PRO_ANNUAL", productEnv: "STRIPE_PRODUCT_PRO_ANNUAL" },
  studio: { tier: "studio", period: "monthly", amountCents: 2400, priceEnv: "STRIPE_PRICE_STUDIO", productEnv: "STRIPE_PRODUCT_STUDIO" },
  "studio-annual": { tier: "studio", period: "annual", amountCents: 24000, priceEnv: "STRIPE_PRICE_STUDIO_ANNUAL", productEnv: "STRIPE_PRODUCT_STUDIO_ANNUAL" },
};

// Intro offer the pricing page states: Pro's first month is $5 for new
// customers. Applied as a one-time $4-off promotion code restricted to a
// customer's first purchase; a returning buyer pays the full monthly price.
const INTRO_OFFER = { plan: "pro", amountCents: 500, discountCents: 400 };

// The recurring tier a contract plan grants (used for entitlements).
const TIER_LIMITS = {
  free: { tier: "free", photosPerBatch: 5, reviewGrid: false, csvManifest: false },
  pro: { tier: "pro", photosPerBatch: 200, reviewGrid: true, csvManifest: true },
  studio: { tier: "studio", photosPerBatch: 1000, reviewGrid: true, csvManifest: true },
};

const orderCents = (order) =>
  typeof order?.amount_usd === "number" ? Math.round(order.amount_usd * 100) : null;

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
const wantsBrowser = (request) => /text\/html/i.test(request.headers.get("Accept") ?? "");
const notReadyPayload = { ready: false, error: "google_auth_not_configured", message: "Google sign-in is not configured yet." };
// The key the environment charges with, chosen by the deployed environment
// (never by which key happens to exist): preview charges with the test key,
// production with the live key. Preview Workers carry both secret names; if the
// test key is absent, preview checkout stays disabled.
const paymentKey = (env) =>
  env.SHIPSITE_ENVIRONMENT === "production"
    ? (env.PAYMENT_SECRET_KEY ?? "")
    : (env.PAYMENT_TEST_SECRET_KEY ?? "");
const stripeReady = (env) => Boolean(paymentKey(env));
const orderMode = (env) => /^(?:sk|rk)_live_/.test(paymentKey(env)) ? "live" : "test";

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

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// A platform session row: id, token_hash = SHA-256 hex of the shipsite_session
// cookie token, user_sub, user_email, expires_at (ISO). Unexpired rows only.
async function readShipsiteSession(request, env) {
  const token = parseCookies(request)["shipsite_session"];
  if (!token || !env.DB) return null;
  try {
    return await env.DB.prepare(
      "SELECT id, user_sub, user_email FROM shipsite_sessions WHERE token_hash = ? AND expires_at > ?"
    ).bind(await sha256Hex(token), new Date().toISOString()).first() ?? null;
  } catch { return null; }
}

async function tierForSession(env, { email, userKey }) {
  if (!env.DB) return { tier: "free", subscription: false };
  try {
    const row = await env.DB.prepare(
      "SELECT tier FROM shipsite_orders WHERE (user_key = ? OR email = ?) AND status = 'active' ORDER BY created_at DESC LIMIT 1"
    ).bind(userKey ?? "", email ?? "").first();
    const tier = row?.tier && TIER_LIMITS[row.tier] ? row.tier : "free";
    return { tier, subscription: tier !== "free" };
  } catch { return { tier: "free", subscription: false }; }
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
      Authorization: `Bearer ${paymentKey(env)}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

// Pro's first-month intro is one $4-off coupon, redeemed once, restricted to a
// customer's first purchase. Created on the payment platform the first time a
// checkout needs it, then reused by its stable id derived from this project.
async function ensureIntroPromotionCode(env) {
  const projectId = String(env.SHIPSITE_PROJECT_ID ?? "site");
  const slug = projectId.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20) || "site";
  const couponId = `intro_${slug}_pro_first_month`;
  const promoCode = `INTRO-${slug.toUpperCase().slice(0, 12)}-PRO`;
  // Query by the buyer-facing code, never by object ID. An inactive or
  // ambiguous result cannot silently re-enable an expired offer.
  const lookup = await stripeCall(env, `/promotion_codes?code=${encodeURIComponent(promoCode)}&limit=2`);
  const matches = lookup.data?.data;
  if (lookup.status !== 200 || !Array.isArray(matches) || lookup.data?.has_more !== false || matches.length > 1)
    throw new Error("promotion_lookup_failed");
  function checkedId(promo) {
    const reference = promo?.promotion?.type === "coupon" ? promo.promotion.coupon : promo?.coupon;
    const id = typeof reference === "string" ? reference : reference?.id;
    if (typeof promo?.id !== "string" || !promo.id.trim() || promo.active !== true ||
        promo.code !== promoCode || id !== couponId || promo.restrictions?.first_time_transaction !== true ||
        promo.customer || promo.customer_account) throw new Error("promotion_unavailable");
    return promo.id;
  }
  const prior = await stripeCall(env, `/coupons/${encodeURIComponent(couponId)}`);
  let coupon = prior;
  if (!matches.length && prior.status === 404) {
    coupon = await stripeCall(env, "/coupons", {
      id: couponId,
      name: "Pro first month $5 (new customers)",
      amount_off: String(INTRO_OFFER.discountCents),
      currency: "usd",
      duration: "once",
      max_redemptions: "100000",
    });
  }
  const saved = coupon.data;
  if (coupon.status !== 200 || saved?.id !== couponId || saved.valid !== true ||
      saved.currency !== "usd" || saved.duration !== "once" || saved.amount_off !== INTRO_OFFER.discountCents)
    throw new Error("coupon_unavailable");
  if (matches.length) return checkedId(matches[0]);
  const created = await stripeCall(env, "/promotion_codes", {
    "promotion[type]": "coupon",
    "promotion[coupon]": couponId,
    code: promoCode,
    "restrictions[first_time_transaction]": "true",
  });
  if (created.status !== 200) throw new Error("promotion_code_create_failed");
  return checkedId(created.data);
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
    // Platform sessions first (shipsite_sessions, written by lib/shipsite-auth.mjs),
    // then the site's own legacy fb_session sessions — both stay valid.
    const platform = await readShipsiteSession(request, env);
    if (platform) {
      const { tier, subscription } = await tierForSession(env, {
        email: platform.user_email, userKey: platform.user_sub ? `google:${platform.user_sub}` : null,
      });
      return json({
        signedIn: true,
        user: { email: platform.user_email ?? null, name: platform.user_email ? String(platform.user_email).split("@")[0] : null, picture: null },
        plan: tier,
        subscription,
      }, 200, { "Cache-Control": "no-store" });
    }
    const legacy = await readSession(request, env);
    if (legacy) {
      const { tier, subscription } = await tierForSession(env, { email: legacy.email, userKey: legacy.user_key });
      return json({
        signedIn: true,
        user: { email: legacy.email ?? null, name: legacy.email ? String(legacy.email).split("@")[0] : null, picture: null },
        plan: tier,
        subscription,
      }, 200, { "Cache-Control": "no-store" });
    }
    return json({ signedIn: false }, 401, { "Cache-Control": "no-store" });
  }

  if (path === "/api/auth/logout") {
    // Delete whichever session row matches the cookies present, clear both
    // platform cookies, then 303 to / for a browser or JSON for fetch.
    const token = parseCookies(request)["shipsite_session"];
    const legacyId = parseCookies(request)[SESSION_COOKIE];
    if (env.DB) {
      if (token) {
        try {
          const tokenHash = await sha256Hex(token);
          await env.DB.prepare("DELETE FROM shipsite_sessions WHERE token_hash = ?").bind(tokenHash).run();
        } catch {}
      }
      if (legacyId) {
        try { await env.DB.prepare("DELETE FROM shipsite_auth_sessions WHERE id = ?").bind(legacyId).run(); } catch {}
      }
    }
    const clear = [
      "shipsite_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      "shipsite_session_hint=; Path=/; Secure; SameSite=Lax; Max-Age=0",
    ];
    if (wantsBrowser(request)) {
      const res = new Response(null, { status: 303, headers: { Location: `${url.origin}/` } });
      for (const c of clear) res.headers.append("Set-Cookie", c);
      return res;
    }
    const res = json({ signedOut: true }, 200, { "Cache-Control": "no-store" });
    for (const c of clear) res.headers.append("Set-Cookie", c);
    return res;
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

// Keep browser navigation separate from API clients requesting a JSON session.
function checkoutDestination(data, mode, orderId, projectId, spec, amount) {
  if (data?.mode !== "subscription" || data.livemode !== (mode === "live") ||
      data.client_reference_id !== orderId || data.metadata?.order_id !== orderId ||
      data.metadata.shipsite_project_id !== projectId || data.metadata.tier !== spec.tier ||
      data.metadata.period !== spec.period || data.amount_subtotal !== spec.amountCents || data.currency !== "usd" || data.amount_total !== amount ||
      typeof data.id !== "string" || !/^cs_(test|live)_[A-Za-z0-9]{8,200}$/.test(data.id) ||
      !data.id.startsWith("cs_" + mode + "_") || typeof data.url !== "string") return null;
  let url;
  try { url = new URL(data.url); } catch { return null; }
  // Stripe's hosted checkout now answers /g/pay/<id> (older sessions came
  // back as /c/pay/<id>); both are the same pinned host and session id.
  if (url.protocol !== "https:" || url.hostname !== STRIPE_CHECKOUT_HOST || url.port ||
      url.username || url.password ||
      !["/c/pay/" + data.id, "/g/pay/" + data.id].includes(url.pathname)) return null;
  return url.href;
}

async function checkoutEvent(env, name, orderId, plan, probe, error, extra) {
  if (!env.DB) return;
  try {
    const props = { order_id: orderId, plan, mode: orderMode(env), probe, ...extra, error };
    await env.DB.prepare(
      "INSERT INTO shipsite_events (name, path, props, probe, entrance, created_at) VALUES (?, ?, ?, ?, 0, ?)"
    ).bind(name, "/api/pay/checkout", JSON.stringify(props), probe, now()).run();
  } catch {
    // A telemetry failure must never cause another checkout attempt.
    console.warn("checkout_event_unavailable");
  }
}

async function checkoutResponse(request, url, env) {
  const browser = request.method === "GET" && (wantsBrowser(request) ||
    (request.headers.get("Sec-Fetch-Mode") === "navigate" && !/application\/json/i.test(request.headers.get("Accept") || "")));
  const redirect = (location) => new Response(null, {
    status: 303, headers: { Location: location, "Cache-Control": "private, no-store" },
  });
  const plan = url.searchParams.get("plan") ?? "";
  const spec = Object.hasOwn(TIER_PLANS, plan) ? TIER_PLANS[plan] : null;
  const probe = request.headers.get("x-shipsite-probe") === "1" ? 1 : 0;
  let orderId = null;
  const fail = async (status, error, message = "Checkout is unavailable. Please try again later.") => {
    if (orderId) await checkoutEvent(env, "checkout_error", orderId, plan, probe, error);
    return browser ? redirect("/pricing/?checkout=failed") : json({ url: null, error, message }, status);
  };
  if (!["GET", "POST"].includes(request.method)) return fail(405, "method_not_allowed");
  if (!stripeReady(env)) return fail(503, "stripe_not_connected", "Checkout is not connected yet.");
  if (!spec || url.searchParams.getAll("plan").length !== 1) return fail(400, "unknown_plan", "Unknown plan.");
  const periods = url.searchParams.getAll("period");
  if (periods.length > 1 || (periods[0] && periods[0] !== spec.period))
    return fail(400, "wrong_period", "That plan bills " + spec.period + ".");
  const priceId = env[spec.priceEnv];
  if (!priceId) return fail(503, "missing_price", "Checkout is not connected yet.");
  if (!env.DB || !env.SHIPSITE_PROJECT_ID) return fail(503, "checkout_unavailable");
  try {
    const session = await readSession(request, env);
    const mode = orderMode(env);
    const evsBytes = crypto.getRandomValues(new Uint8Array(8));
    orderId = "evs_" + Array.from(evsBytes, (b) => b.toString(16).padStart(2, "0")).join("");
    let intro = false;
    if (INTRO_OFFER.plan === plan && spec.period === "monthly") {
      const prior = await env.DB.prepare(
        "SELECT 1 FROM shipsite_orders WHERE user_key = ? AND status IN ('active','refunded') AND mode = ? LIMIT 1"
      ).bind(session?.user_key ?? "", mode).first();
      intro = !prior;
    }
    const promoCodeId = intro ? await ensureIntroPromotionCode(env) : null;
    if (intro && (typeof promoCodeId !== "string" || !promoCodeId.trim()))
      return fail(502, "checkout_failed");

    const chargedCents = intro ? INTRO_OFFER.amountCents : spec.amountCents;
    const inserted = await env.DB.prepare(
      "INSERT INTO shipsite_orders (id, user_key, email, tier, period, mode, provider, status, amount_usd, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)"
    ).bind(orderId, session?.user_key ?? null, session?.email ?? null, spec.tier, spec.period,
      mode, "stripe", chargedCents / 100, now(), now()).run();
    if (!inserted.success || inserted.meta?.changes !== 1) return fail(503, "checkout_unavailable");
    const params = {
      mode: "subscription",
      "line_items[0][quantity]": "1",
      "line_items[0][price]": priceId,
      client_reference_id: orderId,
      "metadata[order_id]": orderId,
      "metadata[tier]": spec.tier,
      "metadata[period]": spec.period,
      "metadata[intro]": intro ? "1" : "0",
      "metadata[shipsite_project_id]": env.SHIPSITE_PROJECT_ID ?? "",
      "metadata[shipsite_tier_id]": spec.tier,
      "subscription_data[metadata][order_id]": orderId,
      "subscription_data[metadata][shipsite_project_id]": env.SHIPSITE_PROJECT_ID ?? "",
      "subscription_data[metadata][shipsite_tier_id]": spec.tier,
      success_url: `${url.origin}/api/pay/return?order_id=${orderId}&plan=${spec.tier}`,
      cancel_url: `${url.origin}/pricing/?checkout=cancelled`,
    };
    if (session?.email) params.customer_email = session.email;
    if (promoCodeId) params["discounts[0][promotion_code]"] = promoCodeId;
    if (probe) params["metadata[probe]"] = "1";
    const { status, data } = await stripeCall(env, "/checkout/sessions", params);
    const destination = status >= 200 && status < 300 &&
      checkoutDestination(data, mode, orderId, env.SHIPSITE_PROJECT_ID, spec, chargedCents);
    if (!destination) return fail(502, "checkout_failed");
    const saved = await env.DB.prepare("UPDATE shipsite_orders SET provider_order_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
      .bind(data.id, now(), orderId).run();
    if (!saved.success || saved.meta?.changes !== 1) return fail(503, "checkout_unavailable");
    await checkoutEvent(env, "checkout_started", orderId, plan, probe);
    return browser ? redirect(destination) : json({ url: destination, error: null, order_id: orderId });
  } catch {
    return fail(502, "checkout_failed");
  }
}

async function handlePay(request, url, env) {
  const path = url.pathname;

  if (path === "/api/pay/status") {
    // Readiness for the pages: whether the checkout key is bound and whether it
    // charges live or test. The mode is read from the key itself.
    const key = paymentKey(env);
    const keysBound = Boolean(key);
    const mode = keysBound ? orderMode(env) : "setup";
    const products = {};
    for (const [tier, plan] of Object.entries(TIER_PLANS)) {
      const product = env[plan.productEnv];
      if (product) products[tier] = product;
    }
    return json({ ready: keysBound && Object.keys(products).length > 0, keysBound, mode, project: env.SHIPSITE_PROJECT_ID ?? null, products });
  }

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

  if (path === "/api/pay/checkout") return checkoutResponse(request, url, env);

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
    const tier = order.tier;
    const expectedCents = orderCents(order);
    const projectId = String(data.metadata?.shipsite_project_id ?? "");
    if (
      data.payment_status !== "paid" ||
      (data.metadata?.order_id && data.metadata.order_id !== orderId) ||
      (data.metadata?.tier && data.metadata.tier !== tier) ||
      (data.metadata?.shipsite_tier_id && data.metadata.shipsite_tier_id !== tier) ||
      (projectId && env.SHIPSITE_PROJECT_ID && projectId !== String(env.SHIPSITE_PROJECT_ID)) ||
      String(data.currency ?? "").toLowerCase() !== "usd" ||
      expectedCents === null ||
      data.amount_total !== expectedCents
    ) {
      return json({ status: "pending", tier: order.tier });
    }
    await env.DB.prepare("UPDATE shipsite_orders SET status = ?, updated_at = ? WHERE id = ? AND status = 'pending'")
      .bind("active", now(), orderId).run();
    return json({ status: "paid", tier: order.tier });
  }

  if (path === "/api/pay/webhook") {
    const raw = await request.text();
    const secret = env.STRIPE_WEBHOOK_SECRET;
    const okSig = await verifyStripeSignature(raw, request.headers.get("Stripe-Signature") ?? "", secret);
    if (!okSig) return json({ received: false, error: "bad_signature" }, 400);
    let event;
    try { event = JSON.parse(raw); } catch { return json({ received: false, error: "bad_payload" }, 400); }
    try {
      await fulfillStripeEvent(event, env);
      return json({ received: true });
    } catch {
      return json({ received: false, error: "fulfillment_failed" }, 500);
    }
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

const fulfilledTableReady = new WeakMap();

function ensureFulfilledTable(env) {
  const db = env.DB;
  if (!fulfilledTableReady.has(db)) {
    const ready = db
      .prepare("CREATE TABLE IF NOT EXISTS shipsite_fulfilled_events (event_id TEXT PRIMARY KEY, kind TEXT, created_at INTEGER)")
      .run()
      .catch((error) => { fulfilledTableReady.delete(db); throw error; });
    fulfilledTableReady.set(db, ready);
  }
  return fulfilledTableReady.get(db);
}

async function alreadyFulfilled(env, key) {
  const row = await env.DB
    .prepare("SELECT event_id FROM shipsite_fulfilled_events WHERE event_id = ?")
    .bind(key)
    .first();
  return Boolean(row?.event_id);
}

async function commitFulfilment(env, statements) {
  if (!statements.length) return;
  if (typeof env.DB.batch === "function") {
    await env.DB.batch(statements);
    return;
  }
  for (const statement of statements) await statement.run();
}

function dedupeStatement(env, key, kind) {
  return env.DB
    .prepare("INSERT INTO shipsite_fulfilled_events (event_id, kind, created_at) VALUES (?, ?, ?) ON CONFLICT(event_id) DO NOTHING")
    .bind(key, kind, now());
}

// Receives an ALREADY VERIFIED Stripe event (webhook or relay). No signature
// check here. Dedupes by Stripe event id across both paths, and refunds also
// by refund id. Returns { received: true } only after DB writes commit.
export async function fulfillStripeEvent(event, env) {
  const type = String(event?.type ?? "");
  const object = event?.data?.object ?? {};
  const eventId = String(event?.id ?? "");
  const livemode = event?.livemode === true;
  if (!env.DB) throw new Error("fulfillment_db_missing");

  await ensureFulfilledTable(env);
  if (eventId && await alreadyFulfilled(env, eventId)) {
    return { received: true, duplicate: true };
  }

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    // Only a settled payment grants a plan. Unpaid sessions (including async
    // methods still processing) are acknowledged without granting anything.
    if (object.payment_status !== "paid") {
      return { received: true, skipped: "payment_not_paid" };
    }
    const sessionId = typeof object.id === "string" ? object.id : "";
    const metadata = object.metadata ?? {};
    if (!sessionId) return { received: true, skipped: "missing_session_id" };

    // The durable local order id is required; never fall back to the Stripe id
    // or synthesize an order from an unverified webhook payload.
    const orderRef = metadata.order_id ?? metadata.shipsite_order_id ?? metadata.shipsite_local_order ?? object.client_reference_id;
    const orderId = typeof orderRef === "string" ? orderRef.trim() : "";
    if (!orderId || (object.client_reference_id && String(object.client_reference_id) !== orderId)) {
      return { received: true, skipped: "missing_local_order" };
    }

    const order = await env.DB.prepare("SELECT * FROM shipsite_orders WHERE id = ?").bind(orderId).first();
    if (!order) return { received: true, skipped: "unknown_order" };

    const projectId = String(metadata.shipsite_project_id ?? "");
    if (!projectId || (env.SHIPSITE_PROJECT_ID && projectId !== String(env.SHIPSITE_PROJECT_ID))) {
      return { received: true, skipped: "project_mismatch" };
    }
    const expectedMode = livemode ? "live" : "test";
    if ((order.mode && order.mode !== expectedMode) || (order.provider && order.provider !== "stripe")) {
      return { received: true, skipped: "mode_mismatch" };
    }
    if (order.provider_order_id && order.provider_order_id !== sessionId) {
      return { received: true, skipped: "session_mismatch" };
    }
    if (order.status !== "pending" && order.status !== "active") {
      // Never reactivate refunded or canceled historical orders.
      return { received: true, skipped: "order_not_payable" };
    }

    const tier = String(order.tier ?? "");
    const expectedCents = orderCents(order);
    const tierTags = [metadata.tier, metadata.shipsite_tier_id].filter((value) => value != null && String(value) !== "");
    const tierMatches = TIER_LIMITS[tier] && tier !== "free" && tierTags.every((value) => String(value) === tier);
    if (!tierMatches || (metadata.period && metadata.period !== order.period)) {
      return { received: true, skipped: "tier_mismatch" };
    }
    if (expectedCents === null || object.amount_total !== expectedCents || String(object.currency ?? "").toLowerCase() !== "usd") {
      return { received: true, skipped: "amount_or_currency_mismatch" };
    }

    // Buyer binding: signed-in orders carry the buyer's account email and key.
    const buyerEmail = object.customer_details?.email ?? object.customer_email ?? null;
    if (order.email && (!buyerEmail || String(buyerEmail).toLowerCase() !== String(order.email).toLowerCase())) {
      return { received: true, skipped: "buyer_mismatch" };
    }
    if (order.user_key && metadata.user_key && String(metadata.user_key) !== String(order.user_key)) {
      return { received: true, skipped: "buyer_mismatch" };
    }

    const statements = [];
    if (order.status !== "active" || order.provider_order_id !== sessionId) {
      statements.push(
        env.DB
          .prepare("UPDATE shipsite_orders SET status = ?, provider_order_id = COALESCE(provider_order_id, ?), updated_at = ? WHERE id = ? AND status IN ('pending', 'active')")
          .bind("active", sessionId, now(), orderId)
      );
    }
    if (eventId) statements.push(dedupeStatement(env, eventId, type));
    await commitFulfilment(env, statements);
    await checkoutEvent(env, "purchase", orderId, tier, order.probe ? 1 : 0, undefined, {
      amount_usd: typeof object.amount_total === "number" ? object.amount_total / 100 : null,
      provider: "stripe",
      session_id: sessionId,
    });
    return { received: true, order_id: orderId };
  }

  const statements = [];
  if (type === "customer.subscription.deleted" && object.id) {
    statements.push(
      env.DB
        .prepare("UPDATE shipsite_orders SET status = ?, updated_at = ? WHERE provider_order_id = ? AND status = ?")
        .bind("canceled", now(), object.id, "active"),
      env.DB
        .prepare("UPDATE shipsite_orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?")
        .bind("canceled", now(), object.id, "active")
    );
  }

  if (type === "charge.refunded" && object.id) {
    const refundId = String(object.refunds?.data?.[0]?.id ?? object.id);
    if (await alreadyFulfilled(env, `refund:${refundId}`)) {
      if (eventId) await commitFulfilment(env, [dedupeStatement(env, eventId, type)]);
      return { received: true, duplicate: true };
    }
    const refundedAt = now();
    const paymentRef = object.payment_intent ?? object.id;
    statements.push(
      env.DB
        .prepare("UPDATE shipsite_orders SET status = ?, updated_at = ? WHERE provider_order_id = ?")
        .bind("refunded", refundedAt, paymentRef),
      env.DB
        .prepare("UPDATE shipsite_orders SET status = ?, updated_at = ? WHERE id = ?")
        .bind("refunded", refundedAt, paymentRef),
      dedupeStatement(env, `refund:${refundId}`, "charge.refunded")
    );
  }

  if (eventId) statements.push(dedupeStatement(env, eventId, type));
  await commitFulfilment(env, statements);
  if (type === "charge.refunded" && object.id) {
    const paymentRef = object.payment_intent ?? object.id;
    const refunded = await env.DB
      .prepare("SELECT id, tier, probe FROM shipsite_orders WHERE provider_order_id = ? OR id = ? LIMIT 1")
      .bind(paymentRef, paymentRef)
      .first();
    if (refunded) {
      await checkoutEvent(env, "refund", String(refunded.id), String(refunded.tier ?? ""), refunded.probe ? 1 : 0, undefined, {
        amount_usd: typeof object.amount_refunded === "number" ? object.amount_refunded / 100 : null,
        provider: "stripe",
        refund_id: String(object.refunds?.data?.[0]?.id ?? object.id),
      });
    }
  }
  return { received: true };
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

// Server-only event names: the Worker emits these itself (checkout grants and
// refunds use evs_<16 lower hex> order ids); a client POST carrying one is
// rejected, never persisted.
const SERVER_ONLY_EVENT_NAMES = new Set(["checkout_started", "purchase", "refund"]);
const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,63}$/;
const PATH_RE = /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/]{0,300}$/;

async function handleSiteEvent(request, url, env) {
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_json" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_payload" }, 400);
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!EVENT_NAME_RE.test(name)) return json({ error: "bad_name" }, 400);
  if (SERVER_ONLY_EVENT_NAMES.has(name)) return json({ error: "server_only_name" }, 400);
  const path = typeof body.path === "string" && PATH_RE.test(body.path) ? body.path : "/";
  const props = body.props && typeof body.props === "object" && !Array.isArray(body.props)
    ? JSON.parse(JSON.stringify(body.props))
    : {};
  const siteVersionId = typeof props.site_version_id === "string" && /^ver_[a-zA-Z0-9_.-]{1,124}$/.test(props.site_version_id)
    ? props.site_version_id : null;
  const probe = props.probe ? 1 : 0;
  const entrance = props.entrance ? 1 : 0;
  const sid = typeof body.sid === "string" && body.sid.length <= 64 ? body.sid : null;
  // Consent: the kit only sends in consented, anonymous-safe mode; a probe
  // event (automated browser, self-test) is still stored but flagged so
  // reporting filters it out.
  try {
    await env.DB.prepare(
      "INSERT INTO shipsite_events (name, path, props, site_version_id, probe, entrance, sid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(name, path, JSON.stringify(props), siteVersionId, probe, entrance, sid, Date.now()).run();
  } catch (err) {
    return json({ error: "storage_failed", message: String(err && err.message || err) }, 500);
  }
  return json({ received: true });
}

export async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/api/_site/contact") return handleContact(request, url, env);
  if (path === "/api/_site/events") {
    // Site event sink: validate, persist to this site's isolated D1, then ack.
    return handleSiteEvent(request, url, env);
  }
  if (path.startsWith("/api/auth/")) return handleAuth(request, url, env);
  if (path.startsWith("/api/pay/")) return handlePay(request, url, env);
  return json({ error: "not_found", message: "Unknown API route." }, 404);
}
