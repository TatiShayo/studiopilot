-- StudioPilot Database Schema
-- Migration 002: Stripe webhook idempotency ledger
--
-- Stripe retries failed deliveries and delivers at-least-once; a captured
-- signed payload can also be replayed verbatim. Every processed event id is
-- recorded here; a duplicate insert (unique violation 23505) short-circuits
-- re-processing before any payment or membership is written twice.

create table if not exists public.stripe_events (
  id text primary key,
  type text,
  received_at timestamptz not null default now()
);

alter table public.stripe_events enable row level security;
-- No policies: only the service-role client (which bypasses RLS) writes here.
