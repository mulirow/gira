import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { MeController } from "../controllers/me-controller.js";
import { errorResponseSchema } from "../schemas/common.js";
import { meResponseSchema } from "../schemas/me.js";

export const meRoutes: FastifyPluginAsyncZod<{ controller: MeController }> = async (app, { controller }) => {
  app.get(
    "/api/me",
    { preHandler: app.requireAuth, schema: { response: { 200: meResponseSchema, 401: errorResponseSchema } } },
    (request) => controller.me(request),
  );
};
