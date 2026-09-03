import { describe, it, expect, beforeEach } from "vitest";
import {
  generatePortalToken,
  consumeSingleUsePortalToken,
  verifyPortalToken,
  clearRevokedTokens,
} from "../src/lib/portal-token";

describe("StudioPilot Single-Use Nonce & Deliverable Approval Security", () => {
  beforeEach(() => {
    clearRevokedTokens();
  });

  it("permits initial consumption of a single-use token and revokes it immediately", () => {
    const token = generatePortalToken({
      clientId: "client_acme",
      clientEmail: "boss@acme.com",
      studioSlug: "art-studio",
      singleUse: true,
      scopes: ["portal:read"],
    });

    // First consumption succeeds
    const firstAttempt = consumeSingleUsePortalToken(token, {
      expectedStudioSlug: "art-studio",
      expectedClientId: "client_acme",
    });
    expect(firstAttempt.isValid).toBe(true);
    expect(firstAttempt.payload?.clientId).toBe("client_acme");

    // Second consumption (replay attack) is strictly blocked
    const replayAttempt = consumeSingleUsePortalToken(token, {
      expectedStudioSlug: "art-studio",
      expectedClientId: "client_acme",
    });
    expect(replayAttempt.isValid).toBe(false);
    expect(replayAttempt.error).toContain("Token has been revoked or already consumed");

    // Regular verification also confirms revocation
    const regularCheck = verifyPortalToken(token);
    expect(regularCheck.isValid).toBe(false);
    expect(regularCheck.error).toContain("Token has been revoked or already consumed");
  });

  it("preserves multi-use tokens when singleUse is false", () => {
    const token = generatePortalToken({
      clientId: "client_regular",
      clientEmail: "user@regular.com",
      studioSlug: "art-studio",
      singleUse: false,
    });

    const first = consumeSingleUsePortalToken(token);
    const second = consumeSingleUsePortalToken(token);

    expect(first.isValid).toBe(true);
    expect(second.isValid).toBe(true);
  });
});
