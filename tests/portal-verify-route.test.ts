import { describe, it, expect, vi, beforeEach } from "vitest";
import { POST } from "../src/app/api/portal/verify/route";
import { generatePortalToken, clearRevokedTokens } from "../src/lib/portal-token";

// Hermetic: no Supabase env in this worker, so the route takes its dev branch
// unless explicitly stubbed below.
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

const mockMaybeSingle = vi.fn();
const mockEq = vi.fn(() => ({ maybeSingle: mockMaybeSingle }));
const mockSelect = vi.fn(() => ({ eq: mockEq }));
const mockFrom = vi.fn(() => ({ select: mockSelect }));

vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ from: mockFrom }),
}));

function post(body: unknown) {
  return POST(
    new Request("http://localhost:3000/api/portal/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

function makeToken(overrides: Partial<Parameters<typeof generatePortalToken>[0]> = {}) {
  return generatePortalToken({
    clientId: "client-1",
    clientEmail: "jane@example.com",
    studioSlug: "downtown-sanctuary",
    ...overrides,
  });
}

describe("POST /api/portal/verify", () => {
  beforeEach(() => {
    clearRevokedTokens();
    mockMaybeSingle.mockReset();
    mockMaybeSingle.mockResolvedValue({ data: null });
  });

  it("rejects a request with no token", async () => {
    const res = await post({ studioSlug: "downtown-sanctuary" });
    expect(res.status).toBe(401);
  });

  it("rejects malformed JSON", async () => {
    const res = await POST(
      new Request("http://localhost:3000/api/portal/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not-json{",
      })
    );
    expect(res.status).toBe(400);
  });

  it("accepts a valid token and returns the verified identity (dev mode)", async () => {
    const res = await post({
      token: makeToken(),
      studioSlug: "downtown-sanctuary",
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.client.id).toBe("client-1");
    expect(json.client.email).toBe("jane@example.com");
  });

  it("rejects a token minted for a different studio (boundary enforcement)", async () => {
    const res = await post({
      token: makeToken(),
      studioSlug: "uptown-yoga",
    });
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toContain("Studio boundary mismatch");
  });

  it("rejects a tampered token", async () => {
    const token = makeToken();
    const [header, , signature] = token.split(".");
    const forgedPayload = Buffer.from(
      JSON.stringify({ clientId: "client-1", clientEmail: "attacker@example.com", scopes: ["portal:full"] })
    )
      .toString("base64")
      .replace(/=/g, "")
      .replace(/\+/g, "-")
      .replace(/\//g, "_");

    const res = await post({
      token: `${header}.${forgedPayload}.${signature}`,
      studioSlug: "downtown-sanctuary",
    });
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toContain("Invalid signature");
  });

  it("rejects an expired token", async () => {
    const res = await post({
      token: makeToken({ expiresInSeconds: -10 }),
      studioSlug: "downtown-sanctuary",
    });
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error).toContain("expired");
  });

  describe("when Supabase is configured", () => {
    beforeEach(() => {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://test.supabase.co";
      process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key";
    });

    it("returns the database row when the email matches the signed token", async () => {
      mockMaybeSingle.mockResolvedValue({
        data: { id: "client-1", name: "Jane", email: "jane@example.com", class_credits: 3 },
      });

      const res = await post({ token: makeToken(), studioSlug: "downtown-sanctuary" });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.client.class_credits).toBe(3);
    });

    it("rejects when the database email no longer matches the token", async () => {
      mockMaybeSingle.mockResolvedValue({
        data: { id: "client-1", name: "Jane", email: "new-address@example.com", class_credits: 3 },
      });

      const res = await post({ token: makeToken(), studioSlug: "downtown-sanctuary" });
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toContain("no longer matches");
    });

    it("rejects when the client row no longer exists", async () => {
      mockMaybeSingle.mockResolvedValue({ data: null });

      const res = await post({ token: makeToken(), studioSlug: "downtown-sanctuary" });
      expect(res.status).toBe(401);
    });
  });
});
