import type { Writable } from "node:stream";
import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import type { Env } from "./config/env.js";
import { createAdminUsersController } from "./controllers/admin-users-controller.js";
import { createAdminCoordinationsController } from "./controllers/admin-coordinations-controller.js";
import { createBookingsController } from "./controllers/bookings-controller.js";
import { createResourcesController } from "./controllers/resources-controller.js";
import { createHealthController } from "./controllers/health-controller.js";
import { createMeController } from "./controllers/me-controller.js";
import type { Mailer } from "./domain/mail.js";
import { createAuth, type Auth } from "./lib/auth.js";
import { createMetrics, type Metrics } from "./lib/metrics.js";
import { registerMetrics } from "./plugins/metrics.js";
import { metricsRoutes } from "./routes/metrics.js";
import { registerAuth } from "./plugins/auth.js";
import { buildLoggerOptions, genRequestId, serializeRequest } from "./lib/logger.js";
import { handleFrameworkError, registerErrorHandler } from "./plugins/error-handler.js";
import { registerOpenapi } from "./plugins/openapi.js";
import { createAdminRepository } from "./repositories/admin-repository.js";
import { createBookingRepository } from "./repositories/booking-repository.js";
import { createCoordinationRepository } from "./repositories/coordination-repository.js";
import { createHealthRepository } from "./repositories/health-repository.js";
import type { PrismaClient } from "./repositories/prisma-client.js";
import { createResourceRepository } from "./repositories/resource-repository.js";
import { createUserRepository } from "./repositories/user-repository.js";
import { adminUsersRoutes } from "./routes/admin-users.js";
import { adminCoordinationsRoutes } from "./routes/admin-coordinations.js";
import { bookingsRoutes } from "./routes/bookings.js";
import { resourcesRoutes } from "./routes/resources.js";
import { healthRoutes } from "./routes/health.js";
import { meRoutes } from "./routes/me.js";

const BODY_LIMIT_BYTES = 64 * 1024;

export interface AppDeps {
  prisma: PrismaClient;
  /** Sends the auth e-mails (verification, "you already have an account"). */
  mailer: Mailer;
  /** Test seam: a prepared better-auth instance. Defaults to createAuth(env, prisma). */
  auth?: Auth;
  /** Test seam: a prepared metrics registry. Defaults to createMetrics(). */
  metrics?: Metrics;
  /** Test seam: where pino writes. Defaults to stdout. */
  logStream?: Writable;
}

const MAX_PARAM_LENGTH = 128;

export function buildApp(env: Env, deps: AppDeps) {
  const app = Fastify({
    // Same as the idSchema maximum: a longer path param is a plain validation error, not a router 404.
    maxParamLength: MAX_PARAM_LENGTH,
    logger: {
      ...buildLoggerOptions(env),
      serializers: { req: serializeRequest },
      ...(deps.logStream ? { stream: deps.logStream } : {}),
    },
    genReqId: genRequestId,
    requestIdLogLabel: "requestId",
    bodyLimit: BODY_LIMIT_BYTES,
    // Only the named proxies may set the client IP (X-Forwarded-For); empty means nobody.
    trustProxy: env.TRUST_PROXY.trim() === "" ? false : env.TRUST_PROXY.trim(),
    frameworkErrors: handleFrameworkError,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  const metrics = deps.metrics ?? createMetrics();
  registerMetrics(app, metrics);
  registerErrorHandler(app);
  registerOpenapi(app, env);
  const auth =
    deps.auth ??
    createAuth(env, deps.prisma, deps.mailer, {
      debug: (obj, msg) => app.log.debug(obj, msg),
      info: (obj, msg) => app.log.info(obj, msg),
      warn: (obj, msg) => app.log.warn(obj, msg),
      error: (obj, msg) => app.log.error(obj, msg),
    });
  registerAuth(app, auth, env, metrics);

  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const userRepository = createUserRepository(deps.prisma);
  typedApp.register(meRoutes, { controller: createMeController(userRepository) });
  typedApp.register(adminCoordinationsRoutes, {
    controller: createAdminCoordinationsController({
      coordinations: createCoordinationRepository(deps.prisma),
      users: userRepository,
      now: () => new Date(),
    }, metrics),
  });
  typedApp.register(adminUsersRoutes, {
    controller: createAdminUsersController({ admins: createAdminRepository(deps.prisma) }, metrics),
  });
  typedApp.register(resourcesRoutes, {
    controller: createResourcesController({ resources: createResourceRepository(deps.prisma), users: userRepository }, metrics),
  });
  typedApp.register(bookingsRoutes, {
    controller: createBookingsController({
      bookings: createBookingRepository(deps.prisma),
      users: userRepository,
      now: () => new Date(),
    }, metrics),
  });
  typedApp.register(metricsRoutes, { metrics });
  typedApp.register(healthRoutes, { controller: createHealthController(createHealthRepository(deps.prisma)) });
  return typedApp;
}
