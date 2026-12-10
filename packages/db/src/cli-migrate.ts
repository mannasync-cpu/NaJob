import { parseEnv } from "@xjobs/config";
import { createDb } from "./client.js";

async function main() {
  const env = parseEnv(process.env);
  const handle = await createDb({
    mode: env.DB_MODE,
    connectionString: env.DATABASE_URL,
    dataDir: env.PGLITE_DATA_DIR,
  });
  try {
    await handle.migrate();
    console.log(`[db:migrate] Migrations applied cleanly (${handle.mode})`);
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error("[db:migrate] Failed:", err);
  process.exit(1);
});
