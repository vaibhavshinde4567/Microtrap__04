import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.ts";
import { createMockDb, type DrizzleDbType } from "./mock-db.ts";

declare global {
  var _postgresPool: Pool | undefined;
}

const connectionString =
  process.env["SUPABASE_DB_URL"]?.trim() || process.env["DATABASE_URL"]?.trim() || "";

const hasSqlConfig = Boolean(
  connectionString ||
  (process.env["SQL_HOST"]?.trim() &&
    process.env["SQL_DB_NAME"]?.trim() &&
    process.env["SQL_USER"]?.trim()),
);

export const createPool = () => {
  if (!global._postgresPool) {
    if (connectionString) {
      const isLocal =
        connectionString.includes("localhost") || connectionString.includes("127.0.0.1");
      global._postgresPool = new Pool({
        connectionString,
        ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
        max: 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 25000,
        keepAlive: true,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env["SQL_HOST"],
        user: process.env["SQL_USER"],
        password: process.env["SQL_PASSWORD"],
        database: process.env["SQL_DB_NAME"],
        max: 5,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 25000,
        keepAlive: true,
      });
    }

    global._postgresPool.on("error", (err) => {
      // Catch idle client connection termination gracefully
      if (
        err.message &&
        (err.message.includes("Connection terminated unexpectedly") ||
          err.message.includes("terminating connection"))
      ) {
        // Benign idle timeout drop, pool will reconnect automatically on next query
        return;
      }
      console.error("Unexpected error on idle SQL pool client:", err);
    });
  }
  return global._postgresPool;
};

let db: DrizzleDbType;
if (hasSqlConfig) {
  try {
    const pool = createPool();
    db = drizzle(pool, { schema }) as unknown as DrizzleDbType;
  } catch {
    console.warn("[AI Studio] Database not connected — using in-memory mock");
    db = createMockDb();
  }
} else {
  console.warn("[AI Studio] Database not connected — using in-memory mock");
  db = createMockDb();
}

export { db };
