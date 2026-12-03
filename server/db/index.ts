// Shared DB client (used by Vercel functions + local dev)

import { drizzle } from "drizzle-orm/postgres-js";
import { config } from "dotenv";
import postgres from "postgres";
import * as schema from "./schema.js";

// Local dev convenience. On Vercel, env vars are injected; `.env` usually doesn't exist.
config({ path: ".env" });

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("Missing DATABASE_URL");
}

// Treatment plan writes need an interactive transaction and a transaction-scoped lock.
export const db = drizzle({
  client: postgres(databaseUrl, { idle_timeout: 20 }),
  schema,
});
export { schema };
