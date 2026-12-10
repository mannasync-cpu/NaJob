import { randomBytes } from "node:crypto";
import {
  AtsScoreRequestSchema,
  CreateCareerOrderSchema,
  IdParamSchema,
  type CareerServiceDto,
} from "@xjobs/contracts";
import { auditLogs, careerOrders, careerServices, cvFiles } from "@xjobs/db";
import { careerOrderConfirmationEmail } from "@xjobs/email";
import { and, asc, desc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import type { ApiContext } from "../context.js";
import { safeSendEmail } from "../lib/adapters.js";
import { evaluateAtsResume } from "../lib/ats-scorer.js";
import { toCareerOrderDto } from "../lib/dto.js";
import { ApiHttpError, parseWithSchema } from "../lib/errors.js";
import { createOptionalAuthHook, createRequirePermissionHook } from "../plugins/auth.js";

function toCareerServiceDto(row: typeof careerServices.$inferSelect): CareerServiceDto {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    category: row.category as CareerServiceDto["category"],
    description: row.description,
    deliverables: row.deliverables,
    priceMinor: row.priceMinor,
    currency: row.currency as CareerServiceDto["currency"],
    turnaroundDays: row.turnaroundDays,
    isActive: row.isActive,
  };
}

export function registerCareersRoutes(app: FastifyInstance, ctx: ApiContext): void {
  const requireCareerOwn = createRequirePermissionHook(ctx, "career_orders:manage_own");
  const optionalAuth = createOptionalAuthHook(ctx);

  app.post(
    "/api/v1/career-services/ats-score",
    { preHandler: optionalAuth },
    async (req, reply) => {
      const body = parseWithSchema(AtsScoreRequestSchema, req.body, "ATS CV assessment");
      const assessment = await evaluateAtsResume(body, ctx.env.GEMINI_API_KEY);
      return reply.code(200).send({ assessment });
    },
  );

  app.get("/api/v1/career-services", async (_req, reply) => {
    const rows = await ctx.db
      .select()
      .from(careerServices)
      .where(eq(careerServices.isActive, true))
      .orderBy(asc(careerServices.sortOrder), asc(careerServices.createdAt));

    return reply.code(200).send({ items: rows.map(toCareerServiceDto) });
  });

  app.post(
    "/api/v1/career-services/orders",
    { preHandler: requireCareerOwn },
    async (req, reply) => {
      const body = parseWithSchema(CreateCareerOrderSchema, req.body, "Career service order");
      const principal = req.authUser!;

      const [service] = await ctx.db
        .select()
        .from(careerServices)
        .where(and(eq(careerServices.id, body.serviceId), eq(careerServices.isActive, true)))
        .limit(1);

      if (!service) {
        throw new ApiHttpError(404, "CAREER_SERVICE_NOT_FOUND", "Career service not found");
      }

      if (body.cvFileId) {
        const [cv] = await ctx.db
          .select({ id: cvFiles.id, userId: cvFiles.userId })
          .from(cvFiles)
          .where(eq(cvFiles.id, body.cvFileId))
          .limit(1);

        if (!cv) {
          throw new ApiHttpError(404, "CV_NOT_FOUND", "Referenced CV file not found");
        }
        if (cv.userId !== principal.id) {
          throw new ApiHttpError(403, "FORBIDDEN", "Cannot attach another user's CV file");
        }
      }

      const orderNumber = `ORD-${Date.now()}-${randomBytes(3).toString("hex").toUpperCase()}`;

      const [createdOrder] = await ctx.db
        .insert(careerOrders)
        .values({
          orderNumber,
          userId: principal.id,
          serviceId: service.id,
          cvFileId: body.cvFileId ?? null,
          amountMinor: service.priceMinor,
          currency: service.currency,
          paymentStatus: "UNPAID",
          deliveryStatus: "PENDING",
          targetRole: body.targetRole ?? null,
          notes: body.notes ?? null,
        })
        .returning();

      await ctx.db.insert(auditLogs).values({
        actorUserId: principal.id,
        actorRole: principal.role,
        action: "CAREER_ORDER_CREATED",
        resourceType: "career_order",
        resourceId: createdOrder!.id,
        ipAddress: req.ip,
        details: { orderNumber, serviceId: service.id, amountMinor: service.priceMinor },
      });

      const rendered = careerOrderConfirmationEmail({
        customerName: principal.fullName,
        orderNumber,
        serviceTitle: service.title,
        amountMinor: service.priceMinor,
        currency: service.currency as CareerServiceDto["currency"],
        paymentStatus: "UNPAID",
        deliveryStatus: "PENDING",
        turnaroundDays: service.turnaroundDays,
        orderUrl: `${ctx.env.WEB_URL}/career-services/orders/${createdOrder!.id}`,
      });
      await safeSendEmail(ctx.emailAdapter, {
        to: principal.email,
        ...rendered,
        templateName: "career_order_confirmation",
        metadata: { userId: principal.id, orderId: createdOrder!.id },
      });

      return reply.code(201).send({
        order: toCareerOrderDto(createdOrder!, service.title),
      });
    },
  );

  app.get(
    "/api/v1/career-services/orders",
    { preHandler: requireCareerOwn },
    async (req, reply) => {
      const rows = await ctx.db
        .select({ order: careerOrders, serviceTitle: careerServices.title })
        .from(careerOrders)
        .innerJoin(careerServices, eq(careerOrders.serviceId, careerServices.id))
        .where(eq(careerOrders.userId, req.authUser!.id))
        .orderBy(desc(careerOrders.createdAt));

      return reply.code(200).send({
        items: rows.map((r) => toCareerOrderDto(r.order, r.serviceTitle)),
      });
    },
  );

  app.get(
    "/api/v1/career-services/orders/:id",
    { preHandler: requireCareerOwn },
    async (req, reply) => {
      const params = parseWithSchema(IdParamSchema, req.params, "Career order ID");
      const [row] = await ctx.db
        .select({ order: careerOrders, serviceTitle: careerServices.title })
        .from(careerOrders)
        .innerJoin(careerServices, eq(careerOrders.serviceId, careerServices.id))
        .where(eq(careerOrders.id, params.id))
        .limit(1);

      if (!row) {
        throw new ApiHttpError(404, "CAREER_ORDER_NOT_FOUND", "Career order not found");
      }
      if (row.order.userId !== req.authUser!.id) {
        throw new ApiHttpError(403, "FORBIDDEN", "Not authorized to access this career order");
      }

      return reply.code(200).send({
        order: toCareerOrderDto(row.order, row.serviceTitle),
      });
    },
  );
}
