import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { HealthController } from "../controllers/health-controller.js";

const okSchema = z.object({ status: z.literal("ok") });
const unavailableSchema = z.object({ code: z.string(), message: z.string() });

export const healthRoutes: FastifyPluginAsyncZod<{ controller: HealthController }> = async (app, { controller }) => {
  app.get("/health", { schema: { response: { 200: okSchema } } }, async () => ({ status: "ok" as const }));

  app.get(
    "/health/ready",
    { schema: { response: { 200: okSchema, 503: unavailableSchema } } },
    () => controller.ready(),
  );
};
