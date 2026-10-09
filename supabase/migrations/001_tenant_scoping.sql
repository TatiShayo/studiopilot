-- StudioPilot Database Schema
-- Migration 001: Tenant scoping for all studio tables
--
-- SECURITY: every table below was created without user_id, and every db
-- access path used the service-role key with no user_id filter — any caller
-- read and wrote every studio's rows. This migration adds the ownership
-- column to each table, enables row level security, and installs owner-only
-- policies so even a leaked anon key cannot read across tenants.
--
-- NOTE: existing rows get user_id = NULL and are therefore invisible under
-- RLS. Backfill with real owner ids before relying on RLS in production.

-- 2. Locations
alter table public.locations add column if not exists user_id uuid;
-- 3. Clients
alter table public.clients add column if not exists user_id uuid;
-- 4. Class Types
alter table public.class_types add column if not exists user_id uuid;
-- 5. Staff
alter table public.staff add column if not exists user_id uuid;
-- 6. Class Schedule
alter table public.class_schedule add column if not exists user_id uuid;
-- 7. Class Instances
alter table public.class_instances add column if not exists user_id uuid;
-- 8. Bookings
alter table public.bookings add column if not exists user_id uuid;
-- 9. Payments
alter table public.payments add column if not exists user_id uuid;
-- 10. Memberships
alter table public.memberships add column if not exists user_id uuid;

-- Owner-only RLS on every studio table.
do $$
declare
  t text;
  tables text[] := array[
    'locations', 'clients', 'class_types', 'staff', 'class_schedule',
    'class_instances', 'bookings', 'payments', 'memberships'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_owner_all', t);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() = user_id) with check (auth.uid() = user_id)',
      t || '_owner_all', t
    );
  end loop;
end;
$$;

-- Lookup indexes for the hot scoped queries.
create index if not exists locations_user_idx on public.locations(user_id);
create index if not exists clients_user_idx on public.clients(user_id);
create index if not exists class_types_user_idx on public.class_types(user_id);
create index if not exists staff_user_idx on public.staff(user_id);
create index if not exists class_schedule_user_idx on public.class_schedule(user_id);
create index if not exists class_instances_user_idx on public.class_instances(user_id);
create index if not exists bookings_user_idx on public.bookings(user_id);
create index if not exists payments_user_idx on public.payments(user_id);
create index if not exists memberships_user_idx on public.memberships(user_id);
