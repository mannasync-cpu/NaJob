import { parseEnv } from "@xjobs/config";
import { createDb } from "./client.js";
import { seedDatabase } from "./seed.js";

async function main() {
  const env = parseEnv(process.env);
  const handle = await createDb({
    mode: env.DB_MODE,
    connectionString: env.DATABASE_URL,
    dataDir: env.PGLITE_DATA_DIR,
  });
  try {
    await handle.migrate();
    const summary = await seedDatabase(handle.db);
    console.log("[db:seed] Seeded database:", JSON.stringify(summary));
  } finally {
    await handle.close();
  }
}

main().catch((err) => {
  console.error("[db:seed] Failed:", err);
  process.exit(1);
});
