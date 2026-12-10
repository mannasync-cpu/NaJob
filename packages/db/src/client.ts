import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { Pool } from "pg";
import * as schema from "./schema/index.js";

export type XjobsDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface CreateDbOptions {
  mode: "pglite" | "postgres";
  connectionString?: string;
  dataDir?: string;
  migrationsFolder?: string;
}

export interface DbHandle {
  db: XjobsDatabase;
  mode: "pglite" | "postgres";
  migrate: () => Promise<void>;
  close: () => Promise<void>;
}

export function resolveMigrationsFolder(explicit?: string): string {
  if (explicit) {
    return explicit;
  }
  const here = dirname(fileURLToPath(import.meta.url));
  for (const candidate of [resolve(here, "../drizzle"), resolve(here, "../../drizzle")]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error("Could not locate packages/db/drizzle migrations folder");
}

export async function createDb(options: CreateDbOptions): Promise<DbHandle> {
  const migrationsFolder = resolveMigrationsFolder(options.migrationsFolder);

  if (options.mode === "pglite") {
    const client = options.dataDir ? new PGlite(options.dataDir) : new PGlite();
    await client.waitReady;
    const pgliteDb = drizzlePglite(client, { schema });

    return {
      db: pgliteDb as unknown as XjobsDatabase,
      mode: "pglite",
      migrate: async () => {
        await migratePglite(pgliteDb, { migrationsFolder });
      },
      close: async () => {
        await client.close();
      },
    };
  }

  if (!options.connectionString) {
    throw new Error("connectionString is required when DB mode is 'postgres'");
  }

  const pool = new Pool({ connectionString: options.connectionString });
  const pgDb = drizzlePg(pool, { schema });

  return {
    db: pgDb as unknown as XjobsDatabase,
    mode: "postgres",
    migrate: async () => {
      await migratePg(pgDb, { migrationsFolder });
    },
    close: async () => {
      await pool.end();
    },
  };
}
