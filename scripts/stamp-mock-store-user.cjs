// One-off: stamp every record in the mock store with the dev tenant id so the
// actor-scoped mock backend (dbFor) keeps the seeded data visible to the dev
// actor. Run from the project root.
const fs = require("fs");
const path = require("path");

const storePath = path.join(process.cwd(), "src", "lib", "mock_db_store.json");
const store = JSON.parse(fs.readFileSync(storePath, "utf8"));

const DEV_USER = "dev-user";
const arrays = [
  "locations",
  "clients",
  "class_types",
  "staff",
  "class_schedule",
  "class_instances",
  "bookings",
  "payments",
  "memberships",
];

let stamped = 0;
for (const key of arrays) {
  if (!Array.isArray(store[key])) continue;
  for (const row of store[key]) {
    if (row.user_id !== DEV_USER) {
      row.user_id = DEV_USER;
      stamped++;
    }
  }
}

fs.writeFileSync(storePath, JSON.stringify(store, null, 2) + "\n");
console.log(`stamped ${stamped} rows with user_id=${DEV_USER}`);
