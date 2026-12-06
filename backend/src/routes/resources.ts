import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { ResourcesController } from "../controllers/resources-controller.js";
import { errorResponseSchema } from "../schemas/common.js";
import {
  catalogQuerySchema,
  catalogSchema,
  createResourceBodySchema,
  managedCoordinationListSchema,
  resourceParamsSchema,
  resourceSchema,
  updateResourceBodySchema,
  updateResourceStatusBodySchema,
} from "../schemas/resources.js";

const tags = ["resources"];
const errors = (...statuses: (400 | 403 | 404 | 409)[]) => ({
  401: errorResponseSchema,
  ...Object.fromEntries(statuses.map((status) => [status, errorResponseSchema])),
});
const noContent = z.null();

export const resourcesRoutes: FastifyPluginAsyncZod<{ controller: ResourcesController }> = async (app, { controller }) => {
  const base = "/api/resources";
  // onRequest: anonymous requests get 401 before any body parsing or schema validation (no schema oracle).
  const onRequest = app.requireAuth;

  app.get(
    base,
    { onRequest, schema: { tags, querystring: catalogQuerySchema, response: { 200: catalogSchema, ...errors(400) } } },
    (request) => controller.catalog(request, request.query),
  );

  app.get(
    `${base}/managed`,
    { onRequest, schema: { tags, response: { 200: managedCoordinationListSchema, ...errors() } } },
    (request) => controller.managed(request),
  );

  app.post(
    base,
    {
      onRequest,
      schema: { tags, body: createResourceBodySchema, response: { 201: resourceSchema, ...errors(400, 403, 409) } },
    },
    async (request, reply) => reply.code(201).send(await controller.create(request, request.body)),
  );

  app.patch(
    `${base}/:resourceId`,
    {
      onRequest,
      schema: {
        tags,
        params: resourceParamsSchema,
        body: updateResourceBodySchema,
        response: { 200: resourceSchema, ...errors(400, 403, 404, 409) },
      },
    },
    (request) => controller.update(request, request.params, request.body),
  );

  app.patch(
    `${base}/:resourceId/status`,
    {
      onRequest,
      schema: {
        tags,
        params: resourceParamsSchema,
        body: updateResourceStatusBodySchema,
        response: { 200: resourceSchema, ...errors(400, 403, 404) },
      },
    },
    (request) => controller.updateStatus(request, request.params, request.body),
  );

  app.delete(
    `${base}/:resourceId`,
    {
      onRequest,
      schema: { tags, params: resourceParamsSchema, response: { 204: noContent, ...errors(400, 403, 404, 409) } },
    },
    async (request, reply) => {
      await controller.remove(request, request.params);
      return reply.code(204).send(null);
    },
  );
};
