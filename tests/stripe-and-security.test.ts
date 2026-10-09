import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET as stripeCheckoutGET, POST as stripeCheckoutPOST, getSafeReturnPath } from "../src/app/api/stripe/checkout/route";
import { POST as stripeWebhookPOST } from "../src/app/api/stripe/webhook/route";
import { POST as receiptPOST } from "../src/app/api/payments/receipt/route";
import { NextRequest } from "next/server";
import { dbFor } from "../src/lib/db";

// The db facade is actor-scoped; the seeded mock store belongs to this dev tenant.
const TEST_ACTOR = { userId: "dev-user" };
const db = dbFor(TEST_ACTOR);

// The checkout route now resolves the caller via the Supabase session
// (createClient from @/lib/supabase/server). Stub the session so route tests
// run without a Next request scope; individual tests override the user to
// assert the 401 path.
const mockGetUser = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: mockGetUser },
  }),
}));

describe("Stripe Checkout, Webhook Processing & API Security", () => {
  beforeEach(async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "dev-user" }, error: null } });
    // Reset mock DB before tests
  });

  describe("Stripe Checkout Routes", () => {
    it("GET /api/stripe/checkout redirects to success in development mock mode", async () => {
      const req = new NextRequest("http://localhost:3000/api/stripe/checkout?lookup_key=price_starter");
      const res = await stripeCheckoutGET(req);

      expect(res.status).toBe(307); // Next.js redirect
      const location = res.headers.get("location");
      expect(location).toContain("/dashboard/billing?checkout=success");
    });

    it("POST /api/stripe/checkout returns JSON with simulated checkout URL in dev mode", async () => {
      const req = new Request("http://localhost:3000/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: "client_101",
          plan_id: "Pro",
        }),
      });

      const res = await stripeCheckoutPOST(req);
      expect(res.status).toBe(200);

      const json = await res.json();
      expect(json.url).toBeDefined();
      expect(json.url).toContain("checkout=success");
      expect(json.url).toContain("client_id=client_101");
      expect(json.session_id).toContain("cs_mock_");
    });

    it("POST /api/stripe/checkout handles invalid JSON gracefully with 400 status", async () => {
      const req = new Request("http://localhost:3000/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "invalid-not-json{",
      });

      const res = await stripeCheckoutPOST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toBe("Invalid JSON body");
    });

    it("GET /api/stripe/checkout returns 401 without an authenticated session", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

      const req = new NextRequest("http://localhost:3000/api/stripe/checkout?lookup_key=price_starter");
      const res = await stripeCheckoutGET(req);

      expect(res.status).toBe(401);
    });

    it("POST /api/stripe/checkout returns 401 without an authenticated session", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

      const req = new Request("http://localhost:3000/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_id: "Pro" }),
      });

      const res = await stripeCheckoutPOST(req);
      expect(res.status).toBe(401);
    });

    it("GET rejects unknown lookup keys instead of passing them to Stripe", async () => {
      const req = new NextRequest("http://localhost:3000/api/stripe/checkout?lookup_key=price_attacker_supplied");
      const res = await stripeCheckoutGET(req);

      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Unknown plan");
    });

    it("POST rejects unknown plan ids instead of passing them to Stripe", async () => {
      const req = new Request("http://localhost:3000/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client_id: "client_101", plan_id: "price_attacker_supplied" }),
      });

      const res = await stripeCheckoutPOST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Unknown plan");
    });
  });

  describe("checkout return_url validation", () => {
    const origin = "https://studio.example.com";

    it("falls back to the billing page for off-site and protocol-relative URLs", () => {
      expect(getSafeReturnPath("https://evil.example.com/steal", origin)).toBe(
        "https://studio.example.com/dashboard/billing"
      );
      expect(getSafeReturnPath("//evil.example.com", origin)).toBe(
        "https://studio.example.com/dashboard/billing"
      );
      expect(getSafeReturnPath("/\\evil.example.com", origin)).toBe(
        "https://studio.example.com/dashboard/billing"
      );
      expect(getSafeReturnPath("javascript:alert(1)", origin)).toBe(
        "https://studio.example.com/dashboard/billing"
      );
    });

    it("keeps same-origin relative paths", () => {
      expect(getSafeReturnPath("/dashboard/billing?checkout=success", origin)).toBe(
        "https://studio.example.com/dashboard/billing?checkout=success"
      );
    });
  });

  describe("Stripe Webhook Processing", () => {
    it("processes checkout.session.completed and records payment & active membership", async () => {
      // Create a test client first
      const client = await db.clients.save({
        first_name: "Test",
        last_name: "Subscriber",
        email: "subscriber@example.com",
        phone: "555-0199",
        membership_tier: "Starter",
        join_date: "2026-08-01",
        is_active: false,
      });

      const webhookPayload = {
        type: "checkout.session.completed",
        data: {
          object: {
            id: "cs_test_12345",
            client_reference_id: client.id,
            customer: "cus_test_cust_123",
            subscription: "sub_test_sub_456",
            amount_total: 5900, // $59.00 -> Pro tier
            currency: "usd",
          },
        },
      };

      const req = new Request("http://localhost:3000/api/stripe/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(webhookPayload),
      });

      const res = await stripeWebhookPOST(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.received).toBe(true);

      // Verify client updated to Pro tier and active
      const updatedClient = await db.clients.get(client.id);
      expect(updatedClient?.membership_tier).toBe("Pro");
      expect(updatedClient?.is_active).toBe(true);

      // Verify payment recorded
      const payments = await db.payments.list();
      const payment = payments.find((p) => p.client_id === client.id);
      expect(payment).toBeDefined();
      expect(payment?.amount).toBe(59);
    });

    it("processes customer.subscription.updated and updates membership status", async () => {
      const client = await db.clients.save({
        first_name: "Active",
        last_name: "Member",
        email: "active@example.com",
        phone: "555-0200",
        membership_tier: "Pro",
        join_date: "2026-08-01",
        is_active: true,
      });

      await db.memberships.save({
        client_id: client.id,
        plan_name: "Pro",
        price: 59,
        billing_cycle: "monthly",
        start_date: "2026-08-01",
        stripe_subscription_id: "sub_update_test_123",
        status: "active" as any,
      });

      const updatePayload = {
        type: "customer.subscription.updated",
        data: {
          object: {
            id: "sub_update_test_123",
            customer: "cus_test_123",
            status: "past_due",
          },
        },
      };

      const req = new Request("http://localhost:3000/api/stripe/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatePayload),
      });

      const res = await stripeWebhookPOST(req);
      expect(res.status).toBe(200);

      const memberships = await db.memberships.list();
      const membership = memberships.find((m) => m.stripe_subscription_id === "sub_update_test_123");
      expect(membership?.status).toBe("past_due");
    });

    it("processes customer.subscription.deleted and marks membership as canceled", async () => {
      const client = await db.clients.save({
        first_name: "Canceling",
        last_name: "Client",
        email: "cancel@example.com",
        phone: "555-0201",
        membership_tier: "Studio",
        join_date: "2026-08-01",
        is_active: true,
      });

      await db.memberships.save({
        client_id: client.id,
        plan_name: "Studio",
        price: 99,
        billing_cycle: "monthly",
        start_date: "2026-08-01",
        stripe_subscription_id: "sub_delete_test_789",
        status: "active" as any,
      });

      const deletePayload = {
        type: "customer.subscription.deleted",
        data: {
          object: {
            id: "sub_delete_test_789",
            customer: "cus_delete_123",
          },
        },
      };

      const req = new Request("http://localhost:3000/api/stripe/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(deletePayload),
      });

      const res = await stripeWebhookPOST(req);
      expect(res.status).toBe(200);

      const memberships = await db.memberships.list();
      const membership = memberships.find((m) => m.stripe_subscription_id === "sub_delete_test_789");
      expect(membership?.status).toBe("canceled");
    });

    it("processes invoice.payment_succeeded and logs recurring renewal payment", async () => {
      const client = await db.clients.save({
        first_name: "Renewal",
        last_name: "Client",
        email: "renewal@example.com",
        phone: "555-0202",
        membership_tier: "Pro",
        join_date: "2026-07-01",
        is_active: true,
      });

      await db.memberships.save({
        client_id: client.id,
        plan_name: "Pro",
        price: 59,
        billing_cycle: "monthly",
        start_date: "2026-07-01",
        stripe_subscription_id: "sub_renewal_999",
        status: "active" as any,
      });

      const invoicePayload = {
        type: "invoice.payment_succeeded",
        data: {
          object: {
            id: "in_renewal_invoice_123",
            subscription: "sub_renewal_999",
            customer: "cus_renewal_123",
            amount_paid: 5900,
            currency: "usd",
          },
        },
      };

      const req = new Request("http://localhost:3000/api/stripe/webhook", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invoicePayload),
      });

      const res = await stripeWebhookPOST(req);
      expect(res.status).toBe(200);

      const payments = await db.payments.list();
      const renewalPay = payments.find((p) => p.description?.includes("in_renewal_invoice_123"));
      expect(renewalPay).toBeDefined();
      expect(renewalPay?.amount).toBe(59);
    });

    it("ignores replayed events (idempotency ledger)", async () => {
      const client = await db.clients.save({
        first_name: "Replay",
        last_name: "Victim",
        email: "replay@example.com",
        membership_tier: "Starter",
        join_date: "2026-08-01",
        is_active: false,
      });

      const webhookPayload = {
        id: "cs_replay_test_001",
        type: "checkout.session.completed",
        data: {
          object: {
            client_reference_id: client.id,
            customer: "cus_replay_test",
            subscription: "sub_replay_test",
            amount_total: 5900,
            currency: "usd",
          },
        },
      };

      const post = () =>
        stripeWebhookPOST(
          new Request("http://localhost:3000/api/stripe/webhook", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(webhookPayload),
          })
        );

      const first = await post();
      expect(first.status).toBe(200);
      expect((await first.json()).received).toBe(true);

      const second = await post();
      expect(second.status).toBe(200);
      expect((await second.json()).duplicate).toBe(true);

      // Exactly one payment recorded despite two deliveries.
      const payments = await db.payments.list();
      expect(payments.filter((p) => p.client_id === client.id).length).toBe(1);
    });
  });

  describe("Payment Receipt Route Security", () => {
    it("rejects receipt POST request missing paymentId", async () => {
      const req = new Request("http://localhost:3000/api/payments/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      const res = await receiptPOST(req);
      expect(res.status).toBe(400);
      const json = await res.json();
      expect(json.error).toContain("Missing or invalid paymentId");
    });

    it("returns 401 without an authenticated session in EVERY environment", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

      const req = new Request("http://localhost:3000/api/payments/receipt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentId: "pay-123" }),
      });

      const res = await receiptPOST(req);
      expect(res.status).toBe(401);
    });
  });

  describe("Outstanding Report Route Security", () => {
    it("returns 401 without an authenticated session in EVERY environment", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });

      const { POST } = await import("../src/app/api/payments/outstanding-report/route");
      const res = await POST();
      expect(res.status).toBe(401);
    });
  });
});
