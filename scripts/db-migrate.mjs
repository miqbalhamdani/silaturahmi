// Applies db/schema.sql. Safe to run again. Needs Neon's direct (unpooled) URL.
import { readFile } from "node:fs/promises";
import nextEnv from "@next/env";
import postgres from "postgres";

nextEnv.loadEnvConfig(process.cwd());
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL_UNPOOLED is not set. See docs/setup.md.");
if (new URL(url).hostname.includes("-pooler.")) throw new Error("Use DATABASE_URL_UNPOOLED for schema changes.");

const sql = postgres(url, { max: 1, connect_timeout: 15 });
try {
  const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
  await sql.begin((tx) => tx.unsafe(schema));
  const tables = await sql`select tablename from pg_tables where schemaname = 'public' order by 1`;
  console.log("Schema applied:", tables.map((t) => t.tablename).join(", "));
} finally {
  await sql.end();
}
