import crypto from "crypto";
import {
  PortalPermissionScope,
  PortalTokenPayload,
  PortalTokenVerificationResult,
} from "./types";

/**
 * Portal-token signing secret.
 *
 * Fails closed: a known default lets anyone mint a portal token for ANY
 * client and read their bookings, credits and waiver status.
 */
function getPortalSecret(): string {
  const secret = process.env.PORTAL_TOKEN_SECRET;
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "PORTAL_TOKEN_SECRET must be set in production — portal tokens would otherwise be forgeable"
    );
  }
  return "dev-only-portal-secret";
}

const DEFAULT_EXPIRY_SECONDS = 60 * 60 * 24 * 7; // 7 days

// In-memory revocation set (can be synced with Redis/Supabase in prod)
const revokedTokenIds = new Set<string>();

export function base64UrlEncode(str: string): string {
  return Buffer.from(str, "utf-8")
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

export function base64UrlDecode(str: string): string {
  let base64 = str.replace(/-/g, "+").replace(/_/g, "/");
  while (base64.length % 4 !== 0) {
    base64 += "=";
  }
  return Buffer.from(base64, "base64").toString("utf-8");
}

function computeHmacSignature(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

export interface GeneratePortalTokenParams {
  clientId: string;
  clientEmail: string;
  studioSlug: string;
  scopes?: PortalPermissionScope[];
  expiresInSeconds?: number;
  singleUse?: boolean;
  secretKey?: string;
}

export function generatePortalToken({
  clientId,
  clientEmail,
  studioSlug,
  scopes = ["portal:read", "portal:book", "portal:cancel", "portal:waiver"],
  expiresInSeconds = DEFAULT_EXPIRY_SECONDS,
  singleUse = false,
  secretKey,
}: GeneratePortalTokenParams): string {
  if (!clientId || !clientEmail || !studioSlug) {
    throw new Error("clientId, clientEmail, and studioSlug are required to generate a portal token");
  }

  const now = Date.now();
  const expiresAt = now + expiresInSeconds * 1000;
  const tokenId = `tok_${crypto.randomBytes(12).toString("hex")}`;

  const payload: PortalTokenPayload = {
    tokenId,
    clientId,
    clientEmail: clientEmail.toLowerCase().trim(),
    studioSlug: studioSlug.toLowerCase().trim(),
    scopes,
    issuedAt: now,
    expiresAt,
    singleUse,
  };

  const header = { alg: "HS256", typ: "SPT" };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const dataToSign = `${encodedHeader}.${encodedPayload}`;
  const signature = computeHmacSignature(dataToSign, secretKey || getPortalSecret());

  return `${dataToSign}.${signature}`;
}

export interface VerifyPortalTokenOptions {
  requiredScope?: PortalPermissionScope;
  expectedStudioSlug?: string;
  expectedClientId?: string;
  secretKey?: string;
}

export function verifyPortalToken(
  token: string,
  options: VerifyPortalTokenOptions = {}
): PortalTokenVerificationResult {
  if (!token || typeof token !== "string") {
    return { isValid: false, error: "Missing or invalid token format" };
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return { isValid: false, error: "Malformed portal token structure" };
  }

  const [encodedHeader, encodedPayload, signature] = parts;
  const secretKey = options.secretKey || getPortalSecret();

  const dataToSign = `${encodedHeader}.${encodedPayload}`;
  const expectedSignature = computeHmacSignature(dataToSign, secretKey);

  // Constant-time buffer comparison to prevent timing attacks
  const sigBuffer = Buffer.from(signature, "hex");
  const expectedBuffer = Buffer.from(expectedSignature, "hex");

  if (
    sigBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(sigBuffer, expectedBuffer)
  ) {
    return { isValid: false, error: "Invalid signature: token has been tampered with or modified" };
  }

  let payload: PortalTokenPayload;
  try {
    const jsonStr = base64UrlDecode(encodedPayload);
    payload = JSON.parse(jsonStr);
  } catch {
    return { isValid: false, error: "Failed to parse token payload" };
  }

  // Check revocation
  if (revokedTokenIds.has(payload.tokenId)) {
    return { isValid: false, error: "Token has been revoked or already consumed" };
  }

  // Check expiration
  const now = Date.now();
  if (now > payload.expiresAt) {
    return {
      isValid: false,
      error: `Token expired at ${new Date(payload.expiresAt).toISOString()}`,
    };
  }

  // Check Studio Slug boundary
  if (options.expectedStudioSlug) {
    const expected = options.expectedStudioSlug.toLowerCase().trim();
    if (payload.studioSlug !== expected) {
      return {
        isValid: false,
        error: `Studio boundary mismatch: token belongs to studio '${payload.studioSlug}', not '${expected}'`,
      };
    }
  }

  // Check Client ID boundary
  if (options.expectedClientId) {
    if (payload.clientId !== options.expectedClientId) {
      return {
        isValid: false,
        error: `Client ID mismatch: token belongs to client '${payload.clientId}', not '${options.expectedClientId}'`,
      };
    }
  }

  // Check Scope Permissions
  if (options.requiredScope) {
    const hasFullAccess = payload.scopes.includes("portal:full");
    const hasSpecificScope = payload.scopes.includes(options.requiredScope);

    if (!hasFullAccess && !hasSpecificScope) {
      return {
        isValid: false,
        error: `Insufficient permission scope: required '${options.requiredScope}', token granted [${payload.scopes.join(", ")}]`,
      };
    }
  }

  return {
    isValid: true,
    payload,
  };
}

export function revokePortalToken(tokenId: string): void {
  if (tokenId) {
    revokedTokenIds.add(tokenId);
  }
}

export function isPortalTokenRevoked(tokenId: string): boolean {
  return revokedTokenIds.has(tokenId);
}

export function clearRevokedTokens(): void {
  revokedTokenIds.clear();
}

export function consumeSingleUsePortalToken(
  token: string,
  options: VerifyPortalTokenOptions = {}
): PortalTokenVerificationResult {
  const result = verifyPortalToken(token, options);
  if (!result.isValid || !result.payload) {
    return result;
  }

  if (result.payload.singleUse) {
    revokePortalToken(result.payload.tokenId);
  }

  return result;
}
