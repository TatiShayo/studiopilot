import fs from "fs";
import path from "path";
import { describe, it, expect, beforeAll as before, afterAll as after } from "vitest";
import { dbFor } from "../src/lib/db";

// Hermetic: no Supabase env in this worker, so the mock backend is used.
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const MOCK_DB_PATH = path.join(process.cwd(), "src", "lib", "mock_db_store.json");
const BACKUP_DB_PATH = path.join(process.cwd(), "src", "lib", "mock_db_store.json.tenant-backup");

let backupExists = false;

before(() => {
  if (fs.existsSync(MOCK_DB_PATH)) {
    fs.copyFileSync(MOCK_DB_PATH, BACKUP_DB_PATH);
    backupExists = true;
  }
});

after(() => {
  if (backupExists) {
    fs.copyFileSync(BACKUP_DB_PATH, MOCK_DB_PATH);
    fs.unlinkSync(BACKUP_DB_PATH);
  } else if (fs.existsSync(MOCK_DB_PATH)) {
    fs.unlinkSync(MOCK_DB_PATH);
  }
});

const TENANT_A = { userId: "tenant-a" };
const TENANT_B = { userId: "tenant-b" };

describe("dbFor actor scoping", () => {
  it("hides one tenant's rows from another tenant on every access path", async () => {
    const saved = await dbFor(TENANT_A).clients.save({
      first_name: "Tenant",
      last_name: "A-Only",
      email: "a-only@example.com",
      membership_tier: "Pro",
      join_date: "2026-01-01",
      is_active: true,
    });

    // The owning tenant sees its row...
    expect(await dbFor(TENANT_A).clients.get(saved.id)).not.toBeNull();
    expect((await dbFor(TENANT_A).clients.list()).some((c) => c.id === saved.id)).toBe(true);

    // ...another tenant cannot read it by id, by list, and cannot overwrite it.
    expect(await dbFor(TENANT_B).clients.get(saved.id)).toBeNull();
    expect((await dbFor(TENANT_B).clients.list()).some((c) => c.id === saved.id)).toBe(false);

    await dbFor(TENANT_B).clients.save({ ...saved, membership_tier: "Studio" });
    const afterCrossTenantWrite = await dbFor(TENANT_A).clients.get(saved.id);
    expect(afterCrossTenantWrite?.membership_tier).toBe("Pro");
  });

  it("scopes bookings deletes to the owning tenant", async () => {
    const saved = await dbFor(TENANT_A).bookings.save({
      client_id: "client-scope-test",
      class_instance_id: "inst-scope-test",
      status: "booked",
      booked_at: new Date().toISOString(),
    });

    // Another tenant cannot delete the row...
    expect(await dbFor(TENANT_B).bookings.delete(saved.id)).toBe(false);
    expect(await dbFor(TENANT_A).bookings.get(saved.id)).not.toBeNull();

    // ...its owner can.
    expect(await dbFor(TENANT_A).bookings.delete(saved.id)).toBe(true);
    expect(await dbFor(TENANT_A).bookings.get(saved.id)).toBeNull();
  });
});
