import { BRAND_CONFIG } from "@xjobs/config";
import type { HealthResponse } from "@xjobs/contracts";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";

export function registerHealthRoutes(app: FastifyInstance, ctx: ApiContext): void {
  app.get("/health", async (_req, reply) => {
    await ctx.db.execute(sql`SELECT 1`);
    const payload: HealthResponse = {
      status: "ok",
      productName: BRAND_CONFIG.productName,
      dbOk: true,
      timestamp: new Date().toISOString(),
    };
    return reply.code(200).send(payload);
  });
}
