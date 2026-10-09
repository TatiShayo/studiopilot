import { createClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';

// Database Entity Interfaces
export interface Profile {
  id: string;
  updated_at?: string;
  full_name?: string;
  avatar_url?: string;
  website?: string;
}

export interface Location {
  id: string;
  user_id?: string;
  name: string;
  address?: string;
  timezone: string;
  created_at?: string;
}

export interface Client {
  id: string;
  user_id?: string;
  first_name: string;
  last_name: string;
  email: string;
  phone?: string;
  membership_tier: string; // 'None' | 'Starter' | 'Pro' | 'Studio' | 'VIP'
  join_date: string;
  notes?: string;
  is_active: boolean;
  created_at?: string;
}

export interface ClassType {
  id: string;
  user_id?: string;
  name: string;
  description?: string;
  duration_minutes: number;
  capacity: number;
  price: number;
  color: string;
}

export interface Staff {
  id: string;
  user_id?: string;
  name: string;
  email?: string;
  specialties?: string; // e.g. 'Yoga, Pilates'
  is_active: boolean;
  created_at?: string;
}

export interface ClassSchedule {
  id: string;
  user_id?: string;
  class_type_id: string;
  instructor_id?: string;
  start_time: string; // e.g. '09:00'
  end_time: string; // e.g. '10:00'
  location_id: string;
  is_recurring: boolean;
  day_of_week: number; // 0-6 (0=Sunday, 1=Monday, etc.)
}

export interface ClassInstance {
  id: string;
  user_id?: string;
  class_schedule_id: string;
  date: string; // 'YYYY-MM-DD'
  is_cancelled: boolean;
  cancellation_reason?: string;
}

export interface Booking {
  id: string;
  user_id?: string;
  client_id: string;
  class_instance_id: string;
  status: 'booked' | 'waitlist' | 'cancelled';
  booked_at: string;
  checked_in_at?: string;
}

export interface Payment {
  id: string;
  client_id: string;
  user_id?: string;
  amount: number;
  currency: string;
  method: string; // 'cash' | 'card' | 'M-Pesa'
  description?: string;
  paid_at: string;
}

export interface Membership {
  id: string;
  user_id?: string;
  client_id: string;
  plan_name: string; // 'Starter' | 'Pro' | 'Studio'
  price: number;
  billing_cycle: string; // 'monthly'
  start_date: string;
  end_date?: string;
  stripe_subscription_id?: string;
  status?: "active" | "canceled" | "expired" | "past_due";
}

export interface MockDBStore {
  profiles: Profile[];
  locations: Location[];
  clients: Client[];
  class_types: ClassType[];
  staff: Staff[];
  class_schedule: ClassSchedule[];
  class_instances: ClassInstance[];
  bookings: Booking[];
  payments: Payment[];
  memberships: Membership[];
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = !!(supabaseUrl && supabaseKey);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl!, supabaseKey!)
  : null;

const MOCK_DB_PATH = path.join(process.cwd(), 'src', 'lib', 'mock_db_store.json');

export function readMockDB(): MockDBStore {
  try {
    if (!fs.existsSync(MOCK_DB_PATH)) {
      return {
        profiles: [],
        locations: [],
        clients: [],
        class_types: [],
        staff: [],
        class_schedule: [],
        class_instances: [],
        bookings: [],
        payments: [],
        memberships: []
      };
    }
    const data = fs.readFileSync(MOCK_DB_PATH, 'utf-8');
    return JSON.parse(data);
  } catch (error) {
    console.error("Error reading mock DB:", error);
    return {
      profiles: [],
      locations: [],
      clients: [],
      class_types: [],
      staff: [],
      class_schedule: [],
      class_instances: [],
      bookings: [],
      payments: [],
      memberships: []
    };
  }
}

export function writeMockDB(data: MockDBStore) {
  try {
    fs.writeFileSync(MOCK_DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (error) {
    console.error("Error writing mock DB:", error);
  }
}

// ---------------------------------------------------------------------------
// Tenant scoping
//
// SECURITY: every entity row carries user_id (the studio owner's auth uid).
// All data access goes through dbFor(actor): every Supabase read filters by
// user_id and every write stamps it, and the mock backend enforces the same
// contract. The previous unscoped `db` facade used the service-role key with
// no user_id filter at all, so any caller read and wrote every studio's rows.
// The service-role client is now reachable only through the explicitly-named
// `systemDb` escape hatch, which exists for the signature-authenticated
// Stripe webhook (no user session in that context).
// ---------------------------------------------------------------------------

export interface DbActor {
  userId: string;
}

interface DbMethodOptions {
  /** Bypass user_id scoping. Reserved for systemDb (Stripe webhook only). */
  unscoped?: boolean;
}

/**
 * Returns an actor-scoped database facade. `actor.userId` must be the
 * authenticated caller's id; it is applied as a hard filter on every query.
 */
export function dbFor(actor: DbActor) {
  return buildDb(actor);
}

/**
 * Unscoped, service-role facade. ONLY for the Stripe webhook (authenticated
 * by Stripe signature). Do not use in request handlers.
 */
export const systemDb = buildDb(undefined);

function buildDb(actor: DbActor | undefined) {
  const opts: DbMethodOptions = { unscoped: !actor };

  function scopeUserId(): string | undefined {
    return opts.unscoped ? undefined : actor!.userId;
  }

  function stamp<T extends { user_id?: string }>(entity: T): T {
    if (opts.unscoped) return entity;
    return { ...entity, user_id: actor!.userId };
  }

  return {
    locations: {
      list: async (): Promise<Location[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('locations').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().locations;
        return uid ? all.filter(l => l.user_id === uid) : all;
      },
      get: async (id: string): Promise<Location | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('locations').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().locations.find(l => l.id === id && (!uid || l.user_id === uid)) || null;
      },
      save: async (location: Omit<Location, 'id'> & { id?: string }): Promise<Location> => {
        const id = location.id || `loc-${Math.random().toString(36).substr(2, 9)}`;
        const newLoc = stamp({ ...location, id } as Location);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('locations').upsert(newLoc).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.locations.findIndex(l => l.id === id && (!uid || l.user_id === uid));
        if (index > -1) store.locations[index] = newLoc;
        else store.locations.push(newLoc);
        writeMockDB(store);
        return newLoc;
      }
    },

    clients: {
      list: async (): Promise<Client[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('clients').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().clients;
        return uid ? all.filter(c => c.user_id === uid) : all;
      },
      get: async (id: string): Promise<Client | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('clients').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().clients.find(c => c.id === id && (!uid || c.user_id === uid)) || null;
      },
      save: async (client: Omit<Client, 'id'> & { id?: string }): Promise<Client> => {
        const id = client.id || `client-${Math.random().toString(36).substr(2, 9)}`;
        const newClient = stamp({ ...client, id } as Client);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('clients').upsert(newClient).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.clients.findIndex(c => c.id === id && (!uid || c.user_id === uid));
        if (index > -1) store.clients[index] = newClient;
        else store.clients.push(newClient);
        writeMockDB(store);
        return newClient;
      }
    },

    classTypes: {
      list: async (): Promise<ClassType[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_types').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().class_types;
        return uid ? all.filter(c => c.user_id === uid) : all;
      },
      get: async (id: string): Promise<ClassType | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_types').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().class_types.find(c => c.id === id && (!uid || c.user_id === uid)) || null;
      },
      save: async (classType: Omit<ClassType, 'id'> & { id?: string }): Promise<ClassType> => {
        const id = classType.id || `ct-${Math.random().toString(36).substr(2, 9)}`;
        const newCT = stamp({ ...classType, id } as ClassType);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('class_types').upsert(newCT).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.class_types.findIndex(c => c.id === id && (!uid || c.user_id === uid));
        if (index > -1) store.class_types[index] = newCT;
        else store.class_types.push(newCT);
        writeMockDB(store);
        return newCT;
      }
    },

    staff: {
      list: async (): Promise<Staff[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('staff').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().staff;
        return uid ? all.filter(s => s.user_id === uid) : all;
      },
      get: async (id: string): Promise<Staff | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('staff').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().staff.find(s => s.id === id && (!uid || s.user_id === uid)) || null;
      },
      save: async (staff: Omit<Staff, 'id'> & { id?: string }): Promise<Staff> => {
        const id = staff.id || `staff-${Math.random().toString(36).substr(2, 9)}`;
        const newStaff = stamp({ ...staff, id } as Staff);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('staff').upsert(newStaff).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.staff.findIndex(s => s.id === id && (!uid || s.user_id === uid));
        if (index > -1) store.staff[index] = newStaff;
        else store.staff.push(newStaff);
        writeMockDB(store);
        return newStaff;
      }
    },

    classSchedule: {
      list: async (): Promise<ClassSchedule[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_schedule').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().class_schedule;
        return uid ? all.filter(s => s.user_id === uid) : all;
      },
      get: async (id: string): Promise<ClassSchedule | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_schedule').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().class_schedule.find(s => s.id === id && (!uid || s.user_id === uid)) || null;
      },
      save: async (schedule: Omit<ClassSchedule, 'id'> & { id?: string }): Promise<ClassSchedule> => {
        const id = schedule.id || `sched-${Math.random().toString(36).substr(2, 9)}`;
        const newSched = stamp({ ...schedule, id } as ClassSchedule);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('class_schedule').upsert(newSched).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.class_schedule.findIndex(s => s.id === id && (!uid || s.user_id === uid));
        if (index > -1) store.class_schedule[index] = newSched;
        else store.class_schedule.push(newSched);
        writeMockDB(store);
        return newSched;
      }
    },

    classInstances: {
      list: async (): Promise<ClassInstance[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_instances').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().class_instances;
        return uid ? all.filter(c => c.user_id === uid) : all;
      },
      get: async (id: string): Promise<ClassInstance | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('class_instances').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().class_instances.find(c => c.id === id && (!uid || c.user_id === uid)) || null;
      },
      save: async (instance: Omit<ClassInstance, 'id'> & { id?: string }): Promise<ClassInstance> => {
        const id = instance.id || `inst-${Math.random().toString(36).substr(2, 9)}`;
        const newInst = stamp({ ...instance, id } as ClassInstance);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('class_instances').upsert(newInst).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.class_instances.findIndex(c => c.id === id && (!uid || c.user_id === uid));
        if (index > -1) store.class_instances[index] = newInst;
        else store.class_instances.push(newInst);
        writeMockDB(store);
        return newInst;
      }
    },

    bookings: {
      list: async (): Promise<Booking[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('bookings').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().bookings;
        return uid ? all.filter(b => b.user_id === uid) : all;
      },
      get: async (id: string): Promise<Booking | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('bookings').select('*').eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().bookings.find(b => b.id === id && (!uid || b.user_id === uid)) || null;
      },
      save: async (booking: Omit<Booking, 'id'> & { id?: string }): Promise<Booking> => {
        const id = booking.id || `bk-${Math.random().toString(36).substr(2, 9)}`;
        const newBk = stamp({ ...booking, id } as Booking);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('bookings').upsert(newBk).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.bookings.findIndex(b => b.id === id && (!uid || b.user_id === uid));
        if (index > -1) store.bookings[index] = newBk;
        else store.bookings.push(newBk);
        writeMockDB(store);
        return newBk;
      },
      delete: async (id: string): Promise<boolean> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('bookings').delete().eq('id', id);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { error } = await q;
          if (error) throw error;
          return true;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.bookings.findIndex(b => b.id === id && (!uid || b.user_id === uid));
        if (index > -1) {
          store.bookings.splice(index, 1);
          writeMockDB(store);
          return true;
        }
        return false;
      }
    },

    payments: {
      list: async (): Promise<Payment[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('payments').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().payments;
        return uid ? all.filter(p => p.user_id === uid) : all;
      },
      save: async (payment: Omit<Payment, 'id'> & { id?: string }): Promise<Payment> => {
        const id = payment.id || `pay-${Math.random().toString(36).substr(2, 9)}`;
        const newPay = stamp({ ...payment, id } as Payment);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('payments').upsert(newPay).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        store.payments.push(newPay);
        writeMockDB(store);
        return newPay;
      }
    },

    memberships: {
      list: async (): Promise<Membership[]> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('memberships').select('*');
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q;
          if (error) throw error;
          return data || [];
        }
        const uid = scopeUserId();
        const all = readMockDB().memberships;
        return uid ? all.filter(m => m.user_id === uid) : all;
      },
      getForClient: async (clientId: string): Promise<Membership | null> => {
        if (isSupabaseConfigured && supabase) {
          let q = supabase.from('memberships').select('*').eq('client_id', clientId);
          const uid = scopeUserId();
          if (uid) q = q.eq('user_id', uid);
          const { data, error } = await q.maybeSingle();
          if (error) return null;
          return data;
        }
        const uid = scopeUserId();
        return readMockDB().memberships.find(m => m.client_id === clientId && (!uid || m.user_id === uid)) || null;
      },
      save: async (membership: Omit<Membership, 'id'> & { id?: string }): Promise<Membership> => {
        const id = membership.id || `memb-${Math.random().toString(36).substr(2, 9)}`;
        const newMemb = stamp({ ...membership, id } as Membership);
        if (isSupabaseConfigured && supabase) {
          const { data, error } = await supabase.from('memberships').upsert(newMemb).select().single();
          if (error) throw error;
          return data;
        }
        const store = readMockDB();
        const uid = scopeUserId();
        const index = store.memberships.findIndex(m => m.id === id && (!uid || m.user_id === uid));
        if (index > -1) store.memberships[index] = newMemb;
        else store.memberships.push(newMemb);
        writeMockDB(store);
        return newMemb;
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Stripe webhook idempotency ledger
//
// Stripe delivers at-least-once (automatic retries) and a captured signed
// payload can be replayed; without a ledger, a replayed
// checkout.session.completed records the payment and membership twice.
// Mirrors postpilot's stripe_events pattern.
// ---------------------------------------------------------------------------

const processedStripeEvents = new Set<string>();

export async function recordStripeEvent(
  eventId: string,
  type: string
): Promise<{ duplicate: boolean }> {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.from("stripe_events").insert({ id: eventId, type });
    if (error) {
      if (error.code === "23505") return { duplicate: true };
      throw error;
    }
    return { duplicate: false };
  }
  // Dev/mock fallback: per-instance in-memory ledger.
  if (processedStripeEvents.has(eventId)) return { duplicate: true };
  processedStripeEvents.add(eventId);
  return { duplicate: false };
}

// Auto-generate class instances from schedule templates for a date range (YYYY-MM-DD)
export async function syncClassInstances(
  actor: DbActor,
  startDateStr: string,
  endDateStr: string
): Promise<void> {
  const db = dbFor(actor);
  const start = new Date(startDateStr);
  const end = new Date(endDateStr);

  const schedules = await db.classSchedule.list();
  const instances = await db.classInstances.list();

  // Helper to format date as YYYY-MM-DD in local time
  const formatDate = (d: Date) => d.toISOString().split('T')[0];

  const current = new Date(start);
  while (current <= end) {
    const dayOfWeek = current.getDay(); // 0 = Sun, 1 = Mon, etc.
    const dateStr = formatDate(current);

    // Find templates for this day of week
    const dayTemplates = schedules.filter(s => s.day_of_week === dayOfWeek);

    for (const template of dayTemplates) {
      // Check if instance already exists
      const exists = instances.some(
        inst => inst.class_schedule_id === template.id && inst.date === dateStr
      );

      if (!exists) {
        await db.classInstances.save({
          class_schedule_id: template.id,
          date: dateStr,
          is_cancelled: false,
          cancellation_reason: ""
        });
      }
    }

    current.setDate(current.getDate() + 1);
  }
}
