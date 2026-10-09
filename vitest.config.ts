import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    // The business-logic and stripe-and-security suites (and the new
    // db-tenant-scoping suite) operate on the shared mock store file
    // src/lib/mock_db_store.json. Parallel workers clobber each other's
    // writes mid-run, so file execution is sequential.
    fileParallelism: false,
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
