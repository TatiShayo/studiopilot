import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyPortalToken } from "@/lib/portal-token";

/**
 * Server-side portal session bootstrap.
 *
 * The client portal page cannot import portal-token directly: it is a client
 * component and portal-token uses node's crypto, which Next 16 does not
 * polyfill for the browser bundle. Verification therefore happens here, on
 * the server, and the page receives only the verified client identity.
 *
 * Auth model: a signed portal token (HMAC, expiry, studio boundary, scopes).
 * The email is NOT a credential — typing a registered email used to be the
 * entire login. When Supabase is configured we additionally require the
 * database row's email to match the token's signed email, so a stale token
 * minted before an email change stops working.
 */
export async function POST(request: Request) {
  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const token = typeof body?.token === "string" ? body.token : "";
  const studioSlug = typeof body?.studioSlug === "string" ? body.studioSlug : "";

  const verification = verifyPortalToken(token, {
    expectedStudioSlug: studioSlug || undefined,
    requiredScope: "portal:read",
  });

  if (!verification.isValid || !verification.payload) {
    return NextResponse.json(
      { error: verification.error || "Invalid or expired portal link" },
      { status: 401 }
    );
  }

  const payload = verification.payload;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (url && serviceKey) {
    const supabase = createClient(url, serviceKey);
    const { data: client } = await supabase
      .from("clients")
      .select("id, name, email, class_credits")
      .eq("id", payload.clientId)
      .maybeSingle();

    if (!client) {
      return NextResponse.json({ error: "Client no longer exists" }, { status: 401 });
    }

    if (client.email.toLowerCase() !== payload.clientEmail) {
      return NextResponse.json(
        { error: "Portal link no longer matches this client's email" },
        { status: 401 }
      );
    }

    return NextResponse.json({ client });
  }

  // Dev mode without Supabase: trust the signed claims only.
  return NextResponse.json({
    client: {
      id: payload.clientId,
      name: payload.clientEmail,
      email: payload.clientEmail,
      class_credits: 0,
    },
    dev: true,
  });
}
