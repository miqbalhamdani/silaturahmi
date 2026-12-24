import "server-only";

import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is not set. See docs/setup.md.");

// Use Neon's pooled URL. postgres.js pipelines queries over a connection, and
// Neon sleeps after 5 idle minutes, so a few connections closed early are enough.
// bigint (person_edits.id, counts) arrives as a number instead of a string.
export const sql = postgres(databaseUrl, {
  max: 3,
  idle_timeout: 20,
  connect_timeout: 15,
  types: { bigint: { to: 20, from: [20], serialize: (v: number) => String(v), parse: Number } },
});
