import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { DbActor } from "@/lib/db";

/**
 * Resolves the authenticated studio owner.
 *
 * Every dashboard page and server action must resolve its actor through here
 * (and pass it to dbFor) — data access is unscoped otherwise. Unauthenticated
 * callers are redirected to /login rather than silently seeing an empty or
 * (worse) another tenant's dataset.
 */
export async function requireActor(): Promise<DbActor> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  return { userId: user.id };
}
