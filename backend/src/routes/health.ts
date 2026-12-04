import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { HealthController } from "../controllers/health-controller.js";
import { errorResponseSchema } from "../schemas/common.js";
import { healthStatusSchema } from "../schemas/health.js";

export const healthRoutes: FastifyPluginAsyncZod<{ controller: HealthController }> = async (app, { controller }) => {
  app.get("/health", { schema: { response: { 200: healthStatusSchema } } }, async () => ({ status: "ok" as const }));

  app.get(
    "/health/ready",
    { schema: { response: { 200: healthStatusSchema, 503: errorResponseSchema } } },
    () => controller.ready(),
  );
};
