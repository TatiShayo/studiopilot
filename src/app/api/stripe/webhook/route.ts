import { NextResponse } from "next/server";
import Stripe from "stripe";
import { systemDb as db, dbFor, recordStripeEvent } from "@/lib/db";
import type { DbActor } from "@/lib/db";

/**
 * The owning tenant for a row, so webhook writes are stamped with the right
 * user_id instead of landing unowned. Null for legacy/unmigrated rows.
 */
function actorFor(row: { user_id?: string } | null | undefined): DbActor | null {
  return row?.user_id ? { userId: row.user_id } : null;
}

export async function POST(request: Request) {
  try {
    const body = await request.text();
    const signature = request.headers.get("stripe-signature");

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const isProduction = process.env.NODE_ENV === "production";

    let event: any;

    if (webhookSecret && signature && stripeKey) {
      const stripe = new Stripe(stripeKey, {
        apiVersion: "2025-01-27.acacia" as any,
      });

      try {
        event = stripe.webhooks.constructEvent(body, signature, webhookSecret);
        console.log(`Stripe Webhook Verified: ${event.type}`);
      } catch (err: any) {
        console.error("Stripe Webhook Verification Failed:", err.message);
        return NextResponse.json(
          { error: "Webhook signature verification failed" },
          { status: 400 }
        );
      }
    } else {
      if (isProduction) {
        console.error("Stripe Webhook Config Error: Webhook secret or signature is missing in production.");
        return NextResponse.json(
          { error: "Forbidden in production without valid signature" },
          { status: 403 }
        );
      }

      // Fallback/Mock processing for development
      try {
        event = JSON.parse(body);
      } catch (err) {
        console.error("Failed to parse mock event body:", err);
        return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
      }
    }

    // NOTE: this route uses systemDb (the explicitly-unscoped service-role
  // facade). There is no user session in a Stripe webhook; the request is
  // authenticated by the Stripe signature above. All user-facing routes use
  // dbFor(actor) instead.

  // Idempotency guard: record every processed event id before any side effect.
  // A duplicate insert (unique violation 23505, or the in-memory ledger in
  // dev) means Stripe retried or an attacker replayed a captured payload --
  // ack and stop before writing a second payment/membership.
  const eventId = typeof event.id === "string" && event.id ? event.id : null;
  if (eventId) {
    try {
      const { duplicate } = await recordStripeEvent(eventId, String(event.type));
      if (duplicate) {
        console.log(`Stripe webhook duplicate ignored: ${eventId}`);
        return NextResponse.json({ received: true, duplicate: true });
      }
    } catch (err) {
      console.error("Webhook idempotency check failed:", err);
      return NextResponse.json(
        { error: "Webhook handler failed. Please check server logs." },
        { status: 500 }
      );
    }
  }

  const eventType = event.type;    const eventData = event.data?.object || {};

    // Process event types
    switch (eventType) {
      case "checkout.session.completed": {
        const session = eventData;
        const clientId = session.client_reference_id || session.metadata?.client_id;
        const amountTotal = (session.amount_total || 0) / 100;
        const customerId = session.customer;
        const subscriptionId = session.subscription;

        console.log(`Checkout session completed for client ${clientId}, customer ${customerId}`);

        if (clientId) {
          const client = await db.clients.get(clientId);
          if (client) {
            const scoped = actorFor(client) ? dbFor(actorFor(client)!) : db;
            let tier = "Starter";
            if (amountTotal >= 99) tier = "Studio";
            else if (amountTotal >= 59) tier = "Pro";

            await scoped.clients.save({
              ...client,
              membership_tier: tier,
              is_active: true,
            });

            await scoped.memberships.save({
              client_id: clientId,
              plan_name: tier,
              price: amountTotal,
              billing_cycle: "monthly",
              start_date: new Date().toISOString().split("T")[0],
              stripe_subscription_id: subscriptionId || customerId,
              status: "active" as any,
            });
          }

          const writer = actorFor(client) ? dbFor(actorFor(client)!) : db;
          await writer.payments.save({
            client_id: clientId,
            amount: amountTotal,
            currency: session.currency?.toUpperCase() || "USD",
            method: "card",
            description: `Stripe Subscription (${session.id || "checkout"})`,
            paid_at: new Date().toISOString(),
          });
        }
        break;
      }

      case "customer.subscription.updated": {
        const subscription = eventData;
        const customerId = subscription.customer;
        const status = subscription.status; // 'active', 'past_due', 'canceled', 'unpaid'

        console.log(`Subscription updated: ${subscription.id} -> ${status}`);
        const allMemberships = await db.memberships.list();
        const membership = allMemberships.find(
          (m) =>
            m.stripe_subscription_id === subscription.id ||
            m.stripe_subscription_id === customerId
        );

        if (membership) {
          const scoped = actorFor(membership) ? dbFor(actorFor(membership)!) : db;
          let mappedStatus: "active" | "canceled" | "past_due" = "active";
          if (status === "canceled" || status === "unpaid") mappedStatus = "canceled";
          else if (status === "past_due") mappedStatus = "past_due";

          await scoped.memberships.save({
            ...membership,
            status: mappedStatus as any,
          });
        }
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = eventData;
        console.log(`Subscription deleted: ${subscription.id}`);
        const allMemberships = await db.memberships.list();
        const membership = allMemberships.find(
          (m) =>
            m.stripe_subscription_id === subscription.id ||
            m.stripe_subscription_id === subscription.customer
        );

        if (membership) {
          const scoped = actorFor(membership) ? dbFor(actorFor(membership)!) : db;
          await scoped.memberships.save({
            ...membership,
            status: "canceled" as any,
            end_date: new Date().toISOString().split("T")[0],
          });
        }
        break;
      }

      case "invoice.payment_succeeded": {
        const invoice = eventData;
        const customerId = invoice.customer;
        const amountPaid = (invoice.amount_paid || 0) / 100;

        console.log(`Invoice payment succeeded for customer ${customerId}: $${amountPaid}`);
        const allMemberships = await db.memberships.list();
        const membership = allMemberships.find(
          (m) =>
            m.stripe_subscription_id === invoice.subscription ||
            m.stripe_subscription_id === customerId
        );

        if (membership && amountPaid > 0) {
          const scoped = actorFor(membership) ? dbFor(actorFor(membership)!) : db;
          await scoped.payments.save({
            client_id: membership.client_id,
            amount: amountPaid,
            currency: invoice.currency?.toUpperCase() || "USD",
            method: "card",
            description: `Stripe Renewal Invoice (${invoice.id})`,
            paid_at: new Date().toISOString(),
          });
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = eventData;
        const customerId = invoice.customer;
        console.warn(`Invoice payment failed for customer ${customerId}`);

        const allMemberships = await db.memberships.list();
        const membership = allMemberships.find(
          (m) =>
            m.stripe_subscription_id === invoice.subscription ||
            m.stripe_subscription_id === customerId
        );

        if (membership) {
          const scoped = actorFor(membership) ? dbFor(actorFor(membership)!) : db;
          await scoped.memberships.save({
            ...membership,
            status: "past_due" as any,
          });
        }
        break;
      }

      default:
        console.log(`Unhandled Stripe event type: ${eventType}`);
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    console.error("Stripe Webhook Handler Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
