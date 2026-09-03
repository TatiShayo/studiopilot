import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const lookupKey = searchParams.get("lookup_key") || "price_pro";

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const isProduction = process.env.NODE_ENV === "production";

    if (stripeKey) {
      // Real Stripe Checkout Session Integration
      const priceIdMap: Record<string, string> = {
        price_starter: process.env.STRIPE_PRICE_STARTER || "price_starter",
        price_pro: process.env.STRIPE_PRICE_PRO || "price_pro",
        price_studio: process.env.STRIPE_PRICE_STUDIO || "price_studio",
      };

      const priceId = priceIdMap[lookupKey] || lookupKey;

      const params = new URLSearchParams({
        success_url: `${request.nextUrl.origin}/dashboard/billing?checkout=success`,
        cancel_url: `${request.nextUrl.origin}/dashboard/billing?checkout=cancelled`,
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
      } else {
        console.error("Stripe error response:", session);
        throw new Error("Failed to create Stripe checkout session");
      }
    }

    // In production, block missing configuration bypass!
    if (isProduction) {
      console.error("Stripe Integration Error: Missing STRIPE_SECRET_KEY in production.");
      const errRedirect = new URL(
        `/dashboard/billing?checkout=error&msg=BillingServiceUnavailable`,
        request.url
      );
      return NextResponse.redirect(errRedirect);
    }

    // Fallback checkout in dev mode
    const redirectUrl = new URL("/dashboard/billing?checkout=success", request.url);
    return NextResponse.redirect(redirectUrl);
  } catch (error: any) {
    console.error("Stripe Checkout GET Error:", error);
    const errRedirect = new URL(
      `/dashboard/billing?checkout=error&msg=CheckoutSessionFailed`,
      request.url
    );
    return NextResponse.redirect(errRedirect);
  }
}

export async function POST(request: Request) {
  try {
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

    if (stripeKey) {
      const priceIdMap: Record<string, string> = {
        Starter: process.env.STRIPE_PRICE_STARTER || "price_starter",
        Pro: process.env.STRIPE_PRICE_PRO || "price_pro",
        Studio: process.env.STRIPE_PRICE_STUDIO || "price_studio",
      };

      const priceId = priceIdMap[plan_id] || plan_id || "price_pro";

      const params = new URLSearchParams({
        success_url: return_url || `${origin}/dashboard/billing?checkout=success`,
        cancel_url: return_url || `${origin}/dashboard/billing?checkout=cancelled`,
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
      } else {
        console.error("Stripe error response:", session);
        return NextResponse.json(
          { error: session.error?.message || "Failed to create checkout session" },
          { status: 500 }
        );
      }
    }

    if (isProduction) {
      return NextResponse.json(
        { error: "Stripe is not configured in production environment" },
        { status: 503 }
      );
    }

    // Dev/Mock Fallback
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
