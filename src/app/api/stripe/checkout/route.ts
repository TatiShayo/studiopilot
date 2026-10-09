import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Accepted GET lookup keys. Unknown keys are rejected, never passed through. */
const GET_LOOKUP_KEYS = ["price_starter", "price_pro", "price_studio"] as const;
type GetLookupKey = (typeof GET_LOOKUP_KEYS)[number];

/** Accepted POST plan ids (the values the dashboard UI sends). */
const POST_PLAN_IDS = ["Starter", "Pro", "Studio"] as const;
type PostPlanId = (typeof POST_PLAN_IDS)[number];

function isGetLookupKey(value: unknown): value is GetLookupKey {
  return typeof value === "string" && (GET_LOOKUP_KEYS as readonly string[]).includes(value);
}

function isPostPlanId(value: unknown): value is PostPlanId {
  return typeof value === "string" && (POST_PLAN_IDS as readonly string[]).includes(value);
}

/** Resolve a plan to its Stripe price id from the server-side env map only. */
function resolvePriceId(key: GetLookupKey | PostPlanId): string {
  switch (key) {
    case "price_starter":
    case "Starter":
      return process.env.STRIPE_PRICE_STARTER || "price_starter";
    case "price_pro":
    case "Pro":
      return process.env.STRIPE_PRICE_PRO || "price_pro";
    case "price_studio":
    case "Studio":
      return process.env.STRIPE_PRICE_STUDIO || "price_studio";
  }
}

/**
 * Validates a post-checkout return URL. Only same-origin relative paths are
 * accepted; anything else falls back to the billing page. Without this, a
 * caller-supplied return_url becomes an open redirect off-site immediately
 * after payment (and is forwarded to Stripe as the success_url).
 */
export function getSafeReturnPath(returnUrl: unknown, origin: string): string {
  const fallback = `${origin}/dashboard/billing`;
  if (typeof returnUrl !== "string" || !returnUrl) return fallback;
  const trimmed = returnUrl.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\") ||
    trimmed.includes("://") ||
    /[\x00-\x1F\x7F]/.test(trimmed)
  ) {
    return fallback;
  }
  return `${origin}${trimmed}`;
}

async function requireUser() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  return { user };
}

function billingErrorRedirect(request: NextRequest, msg: string) {
  return NextResponse.redirect(
    new URL(`/dashboard/billing?checkout=error&msg=${encodeURIComponent(msg)}`, request.url)
  );
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    const { searchParams } = new URL(request.url);
    const lookupKey = searchParams.get("lookup_key") || "price_pro";

    if (!isGetLookupKey(lookupKey)) {
      return NextResponse.json(
        { error: `Unknown plan. Expected one of: ${GET_LOOKUP_KEYS.join(", ")}` },
        { status: 400 }
      );
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const isProduction = process.env.NODE_ENV === "production";
    const origin = request.nextUrl.origin;

    if (stripeKey) {
      const priceId = resolvePriceId(lookupKey);

      const params = new URLSearchParams({
        success_url: `${origin}/dashboard/billing?checkout=success`,
        cancel_url: `${origin}/dashboard/billing?checkout=cancelled`,
        mode: "subscription",
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1",
      });

      const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });

      const session = await response.json();
      if (session.url) {
        return NextResponse.redirect(session.url);
      }
      console.error("Stripe error response:", session);
      throw new Error("Failed to create Stripe checkout session");
    }

    // In production, block missing configuration bypass!
    if (isProduction) {
      console.error("Stripe Integration Error: Missing STRIPE_SECRET_KEY in production.");
      return billingErrorRedirect(request, "BillingServiceUnavailable");
    }

    // Fallback checkout in dev mode (authenticated users only)
    const redirectUrl = new URL("/dashboard/billing?checkout=success", request.url);
    return NextResponse.redirect(redirectUrl);
  } catch (error) {
    console.error("Stripe Checkout GET Error:", error);
    return billingErrorRedirect(request, "CheckoutSessionFailed");
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUser();
    if (auth.error) return auth.error;

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }

    const { client_id, plan_id, return_url } = body || {};
    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const isProduction = process.env.NODE_ENV === "production";
    const origin = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

    if (!isPostPlanId(plan_id)) {
      return NextResponse.json(
        { error: `Unknown plan. Expected one of: ${POST_PLAN_IDS.join(", ")}` },
        { status: 400 }
      );
    }

    // client_id is an opaque cross-reference into the studio's own client
    // records; keep it a bounded string (no object/array/path injection).
    if (client_id !== undefined && client_id !== null) {
      if (typeof client_id !== "string" || client_id.length === 0 || client_id.length > 64) {
        return NextResponse.json({ error: "Invalid client_id" }, { status: 400 });
      }
    }

    const successUrl = getSafeReturnPath(return_url, origin);
    const cancelUrl = successUrl.includes("?")
      ? `${successUrl}&checkout=cancelled`
      : `${successUrl}?checkout=cancelled`;

    if (stripeKey) {
      const priceId = resolvePriceId(plan_id);

      const params = new URLSearchParams({
        success_url: successUrl,
        cancel_url: cancelUrl,
        mode: "subscription",
        "line_items[0][price]": priceId,
        "line_items[0][quantity]": "1",
      });

      if (client_id) {
        params.append("client_reference_id", client_id);
        params.append("metadata[client_id]", client_id);
      }

      const response = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });

      const session = await response.json();
      if (session.url) {
        return NextResponse.json({ url: session.url, session_id: session.id });
      }
      console.error("Stripe error response:", session);
      return NextResponse.json(
        { error: session.error?.message || "Failed to create checkout session" },
        { status: 500 }
      );
    }

    if (isProduction) {
      return NextResponse.json(
        { error: "Stripe is not configured in production environment" },
        { status: 503 }
      );
    }

    // Dev/Mock Fallback (authenticated users only)
    const simulatedUrl = `${origin}/dashboard/billing?checkout=success&mock=true&client_id=${client_id || ""}`;
    return NextResponse.json({
      url: simulatedUrl,
      session_id: `cs_mock_${Date.now()}`,
    });
  } catch (error: any) {
    console.error("Stripe Checkout POST Error:", error);
    return NextResponse.json({ error: error.message || "Internal server error" }, { status: 500 });
  }
}
