import { describe, it, expect, beforeEach } from "vitest";
import {
  generatePortalToken,
  verifyPortalToken,
  revokePortalToken,
  isPortalTokenRevoked,
  clearRevokedTokens,
  consumeSingleUsePortalToken,
  base64UrlEncode,
  base64UrlDecode,
} from "../src/lib/portal-token";

describe("Client Portal Secure Token Authentication & Permissions", () => {
  beforeEach(() => {
    clearRevokedTokens();
  });

  describe("Base64Url Utilities", () => {
    it("correctly encodes and decodes strings with special characters", () => {
      const original = "Hello World! @#$%^&*()_+~ 12345";
      const encoded = base64UrlEncode(original);
      expect(encoded).not.toContain("+");
      expect(encoded).not.toContain("/");
      expect(encoded).not.toContain("=");

      const decoded = base64UrlDecode(encoded);
      expect(decoded).toBe(original);
    });
  });

  describe("Token Generation & Verification", () => {
    it("generates and verifies a standard client portal token", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        scopes: ["portal:read", "portal:book"],
      });

      expect(typeof token).toBe("string");
      expect(token.split(".").length).toBe(3);

      const verification = verifyPortalToken(token);
      expect(verification.isValid).toBe(true);
      expect(verification.payload?.clientId).toBe("client_123");
      expect(verification.payload?.clientEmail).toBe("jane@example.com");
      expect(verification.payload?.studioSlug).toBe("downtown-sanctuary");
      expect(verification.payload?.scopes).toEqual(["portal:read", "portal:book"]);
    });

    it("throws an error when mandatory generation parameters are missing", () => {
      expect(() =>
        generatePortalToken({
          clientId: "",
          clientEmail: "test@example.com",
          studioSlug: "slug",
        })
      ).toThrow("clientId, clientEmail, and studioSlug are required");
    });

    it("detects and rejects tampered payload data", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
      });

      const parts = token.split(".");
      // Modify payload to escalate client ID
      const fakePayload = base64UrlEncode(
        JSON.stringify({ clientId: "client_999_admin", scopes: ["portal:full"] })
      );
      const tamperedToken = `${parts[0]}.${fakePayload}.${parts[2]}`;

      const result = verifyPortalToken(tamperedToken);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Invalid signature");
    });

    it("detects and rejects forged signatures", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
      });

      const parts = token.split(".");
      const forgedToken = `${parts[0]}.${parts[1]}.badsignaturedeadbeef1234567890abcdef`;

      const result = verifyPortalToken(forgedToken);
      expect(result.isValid).toBe(false);
    });

    it("rejects malformed token strings", () => {
      expect(verifyPortalToken("").isValid).toBe(false);
      expect(verifyPortalToken("invalid-one-part").isValid).toBe(false);
      expect(verifyPortalToken("two.parts").isValid).toBe(false);
      expect(verifyPortalToken("too.many.parts.extra").isValid).toBe(false);
    });

    it("rejects tokens signed with a different secret key", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        secretKey: "secret-key-alpha",
      });

      const result = verifyPortalToken(token, { secretKey: "secret-key-beta" });
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Invalid signature");
    });

    it("rejects expired tokens", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        expiresInSeconds: -10, // Expired 10 seconds ago
      });

      const result = verifyPortalToken(token);
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Token expired");
    });
  });

  describe("Permission Scopes & Boundaries", () => {
    it("allows access when token has the exact required scope", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        scopes: ["portal:book"],
      });

      const result = verifyPortalToken(token, { requiredScope: "portal:book" });
      expect(result.isValid).toBe(true);
    });

    it("allows access to any scope when token has 'portal:full'", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        scopes: ["portal:full"],
      });

      expect(verifyPortalToken(token, { requiredScope: "portal:billing" }).isValid).toBe(true);
      expect(verifyPortalToken(token, { requiredScope: "portal:waiver" }).isValid).toBe(true);
      expect(verifyPortalToken(token, { requiredScope: "portal:deliverables" }).isValid).toBe(true);
    });

    it("denies access when token lacks the required scope", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        scopes: ["portal:read"], // only read
      });

      const result = verifyPortalToken(token, { requiredScope: "portal:billing" });
      expect(result.isValid).toBe(false);
      expect(result.error).toContain("Insufficient permission scope");
    });

    it("enforces studio slug boundary matching", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
      });

      // Valid for downtown-sanctuary
      expect(
        verifyPortalToken(token, { expectedStudioSlug: "downtown-sanctuary" }).isValid
      ).toBe(true);

      // Denied for uptown-yoga
      const mismatch = verifyPortalToken(token, { expectedStudioSlug: "uptown-yoga" });
      expect(mismatch.isValid).toBe(false);
      expect(mismatch.error).toContain("Studio boundary mismatch");
    });

    it("enforces client ID boundary matching", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
      });

      // Valid for client_123
      expect(verifyPortalToken(token, { expectedClientId: "client_123" }).isValid).toBe(true);

      // Denied for client_999
      const mismatch = verifyPortalToken(token, { expectedClientId: "client_999" });
      expect(mismatch.isValid).toBe(false);
      expect(mismatch.error).toContain("Client ID mismatch");
    });
  });

  describe("Token Revocation & Single-Use Tokens", () => {
    it("revokes token and rejects subsequent verification calls", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
      });

      const firstCheck = verifyPortalToken(token);
      expect(firstCheck.isValid).toBe(true);

      const tokenId = firstCheck.payload?.tokenId!;
      revokePortalToken(tokenId);
      expect(isPortalTokenRevoked(tokenId)).toBe(true);

      const secondCheck = verifyPortalToken(token);
      expect(secondCheck.isValid).toBe(false);
      expect(secondCheck.error).toContain("revoked");
    });

    it("consumes single-use token on first verification and blocks subsequent uses", () => {
      const token = generatePortalToken({
        clientId: "client_123",
        clientEmail: "jane@example.com",
        studioSlug: "downtown-sanctuary",
        singleUse: true,
      });

      // First use: Valid
      const firstConsumption = consumeSingleUsePortalToken(token);
      expect(firstConsumption.isValid).toBe(true);

      // Second use: Revoked
      const secondConsumption = consumeSingleUsePortalToken(token);
      expect(secondConsumption.isValid).toBe(false);
      expect(secondConsumption.error).toContain("revoked or already consumed");
    });
  });
});
