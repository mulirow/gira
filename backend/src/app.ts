import Fastify from "fastify";
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from "fastify-type-provider-zod";
import type { Env } from "./config/env.js";
import { buildLoggerOptions, genRequestId, serializeRequest } from "./lib/logger.js";
import { handleFrameworkError, registerErrorHandler } from "./plugins/error-handler.js";
import { registerOpenapi } from "./plugins/openapi.js";
import { healthRoutes } from "./routes/health.js";

const BODY_LIMIT_BYTES = 64 * 1024;

export function buildApp(env: Env) {
  const app = Fastify({
    logger: { ...buildLoggerOptions(env), serializers: { req: serializeRequest } },
    genReqId: genRequestId,
    requestIdLogLabel: "requestId",
    bodyLimit: BODY_LIMIT_BYTES,
    trustProxy: false,
    frameworkErrors: handleFrameworkError,
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  registerErrorHandler(app);
  registerOpenapi(app);

  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  typedApp.register(healthRoutes);
  return typedApp;
}
