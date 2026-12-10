import path from "node:path";
import { parseEnv, type AppEnv } from "@xjobs/config";
import type { PaymentProvider } from "@xjobs/contracts";
import { createDb, seedDatabase, type DbHandle, type XjobsDatabase } from "@xjobs/db";
import type { EmailTransportAdapter } from "@xjobs/email";
import type { PaymentGatewayAdapter } from "@xjobs/payments";
import Fastify, { type FastifyInstance } from "fastify";
import type { ApiContext, RateLimitConfigOptions } from "./context.js";
import { buildEmailAdapter, buildPaymentService } from "./lib/adapters.js";
import { resolveRuntimeSecrets } from "./lib/crypto.js";
import { buildErrorBody, mapErrorToApiResponse } from "./lib/errors.js";
import { parseExpiresInSeconds, RevokedJtiStore } from "./lib/jwt.js";
import { PublicContentStore } from "./lib/public-content.js";
import { createCvStorageAdapter } from "./lib/uploads.js";
import { registerPerformancePlugins } from "./plugins/performance.js";
import { registerSecurityPlugins } from "./plugins/security.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerAuthNdpaRoutes } from "./routes/auth-ndpa.js";
import { registerCareersRoutes } from "./routes/careers.js";
import { registerCommunityRoutes } from "./routes/community.js";
import { registerDocsRoutes } from "./routes/docs.js";
import { registerEmployersRoutes } from "./routes/employers.js";
import { registerFutureRoutes } from "./routes/future.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerJobsCandidateRoutes } from "./routes/jobs-candidate.js";
import { registerPaymentsRoutes } from "./routes/payments.js";

export interface BuildAppOptions {
  db?: XjobsDatabase;
  paymentAdapter?:
    | PaymentGatewayAdapter
    | Partial<Record<PaymentProvider, PaymentGatewayAdapter>>;
  emailAdapter?: EmailTransportAdapter;
  env?: Partial<AppEnv>;
  uploadDir?: string;
  publicContentPath?: string;
  emailSinkDir?: string;
  rateLimit?: RateLimitConfigOptions;
  seedOnStart?: boolean;
  logger?: boolean;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const baseEnv = parseEnv();
  const env: AppEnv = options.env
    ? parseEnv({
        ...process.env,
        ...(Object.fromEntries(
          Object.entries(options.env).map(([k, v]) => [k, v === undefined ? undefined : String(v)]),
        ) as Record<string, string | undefined>),
      })
    : baseEnv;

  let ownedDbHandle: DbHandle | null = null;
  let db: XjobsDatabase;

  if (options.db) {
    db = options.db;
  } else {
    ownedDbHandle = await createDb({
      mode: env.DB_MODE,
      connectionString: env.DATABASE_URL,
      dataDir: env.PGLITE_DATA_DIR,
    });
    await ownedDbHandle.migrate();
    if (options.seedOnStart !== false && env.NODE_ENV !== "production") {
      await seedDatabase(ownedDbHandle.db);
    }
    db = ownedDbHandle.db;
  }

  const secrets = resolveRuntimeSecrets(env, {
    jwtSecret: options.env?.JWT_SECRET,
    mfaEncryptionKey: options.env?.MFA_ENCRYPTION_KEY,
  });

  const uploadDir = path.resolve(options.uploadDir ?? env.UPLOAD_DIR);
  const publicContentPath = path.resolve(
    options.publicContentPath ?? path.join(uploadDir, "..", "content", "public-content.json"),
  );

  const isLocal = env.NODE_ENV === "development" || env.NODE_ENV === "test";
  const globalMax =
    options.rateLimit?.max ?? (isLocal ? Math.max(env.RATE_LIMIT_MAX * 8, 1000) : env.RATE_LIMIT_MAX);
  const parsedAuthMaxEnv = Number.parseInt(process.env.RATE_LIMIT_AUTH_MAX ?? "", 10);
  const localAuthMax =
    Number.isFinite(parsedAuthMaxEnv) && parsedAuthMaxEnv > 0 && parsedAuthMaxEnv <= 100
      ? parsedAuthMaxEnv
      : 40;
  const authMax = options.rateLimit?.authMax ?? (isLocal ? localAuthMax : 10);
  const authIpMax = options.rateLimit?.authIpMax ?? authMax * 5;
  const windowMs = options.rateLimit?.windowMs ?? env.RATE_LIMIT_WINDOW_MS;

  const ctx: ApiContext = {
    db,
    env,
    secrets,
    jwtTtlSeconds: parseExpiresInSeconds(env.JWT_EXPIRES_IN, 86_400),
    revokedJtis: new RevokedJtiStore(),
    paymentService: buildPaymentService(db, env, {
      paymentAdapter: options.paymentAdapter,
    }),
    emailAdapter: buildEmailAdapter(env, db, {
      emailAdapter: options.emailAdapter,
      emailSinkDir: options.emailSinkDir,
    }),
    uploadDir,
    cvStorage: createCvStorageAdapter(env, uploadDir),
    maxCvSizeBytes: env.MAX_CV_SIZE_BYTES,
    publicContentStore: new PublicContentStore(publicContentPath),
    rateLimit: {
      max: globalMax,
      authMax,
      authIpMax,
      windowMs,
    },
  };

  const app = Fastify({
    logger: options.logger ?? false,
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 2 * 1024 * 1024,
  });

  app.decorateRequest("authUser", null);

  if (ownedDbHandle) {
    app.addHook("onClose", async () => {
      await ownedDbHandle.close();
    });
  }

  app.setErrorHandler((err, req, reply) => {
    const mapped = mapErrorToApiResponse(err);
    if (mapped.statusCode >= 500) {
      req.log.error({ err }, mapped.message);
    }
    return reply.code(mapped.statusCode).send(mapped);
  });

  app.setNotFoundHandler((_req, reply) => {
    return reply.code(404).send(buildErrorBody(404, "NOT_FOUND", "Route not found"));
  });

  await registerSecurityPlugins(app, ctx);
  registerPerformancePlugins(app);

  registerHealthRoutes(app, ctx);
  registerDocsRoutes(app);
  registerAuthNdpaRoutes(app, ctx);
  registerJobsCandidateRoutes(app, ctx);
  registerCareersRoutes(app, ctx);
  registerEmployersRoutes(app, ctx);
  registerCommunityRoutes(app, ctx);
  registerFutureRoutes(app, ctx);
  registerPaymentsRoutes(app, ctx);
  registerAdminRoutes(app, ctx);

  return app;
}
