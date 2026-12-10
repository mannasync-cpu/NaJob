import { BRAND_CONFIG, parseEnv } from "@xjobs/config";
import { buildApp } from "./app.js";

async function main(): Promise<void> {
  const env = parseEnv();
  const app = await buildApp({
    logger: env.NODE_ENV !== "test",
    seedOnStart: env.NODE_ENV !== "production",
  });

  const closeGracefully = async (signal: string) => {
    app.log.info({ signal }, `Shutting down ${BRAND_CONFIG.productName} API`);
    await app.close();
    process.exit(0);
  };

  process.on("SIGINT", () => void closeGracefully("SIGINT"));
  process.on("SIGTERM", () => void closeGracefully("SIGTERM"));

  await app.listen({
    port: env.PORT,
    host: "0.0.0.0",
  });
}

main().catch((err) => {
  console.error(`Failed to start ${BRAND_CONFIG.productName} API:`, err);
  process.exit(1);
});
