import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AdminCoordinationsController } from "../controllers/admin-coordinations-controller.js";
import { errorResponseSchema } from "../schemas/common.js";
import {
  coordinationBodySchema,
  coordinationListSchema,
  coordinationParamsSchema,
  coordinationSchema,
  managerCandidateListSchema,
  managerCandidatesQuerySchema,
  managerParamsSchema,
} from "../schemas/coordinations.js";
import { z } from "zod";

const tags = ["admin-coordinations"];
const errors = (...statuses: (400 | 404 | 409)[]) => ({
  401: errorResponseSchema,
  403: errorResponseSchema,
  ...Object.fromEntries(statuses.map((status) => [status, errorResponseSchema])),
});
const noContent = z.null();

export const adminCoordinationsRoutes: FastifyPluginAsyncZod<{ controller: AdminCoordinationsController }> = async (
  app,
  { controller },
) => {
  const base = "/api/admin/coordinations";
  // onRequest: anonymous requests get 401 before any body parsing or schema validation (no schema oracle).
  const onRequest = app.requireAuth;

  app.get(base, { onRequest, schema: { tags, response: { 200: coordinationListSchema, ...errors() } } }, (request) =>
    controller.list(request),
  );

  app.post(
    base,
    { onRequest, schema: { tags, body: coordinationBodySchema, response: { 201: coordinationSchema, ...errors(400, 409) } } },
    async (request, reply) => reply.code(201).send(await controller.create(request, request.body)),
  );

  app.patch(
    `${base}/:coordinationId`,
    {
      onRequest,
      schema: {
        tags,
        params: coordinationParamsSchema,
        body: coordinationBodySchema,
        response: { 200: coordinationSchema, ...errors(400, 404, 409) },
      },
    },
    (request) => controller.rename(request, request.params, request.body),
  );

  app.post(
    `${base}/:coordinationId/archive`,
    {
      onRequest,
      schema: { tags, params: coordinationParamsSchema, response: { 200: coordinationSchema, ...errors(400, 404, 409) } },
    },
    (request) => controller.archive(request, request.params),
  );

  app.post(
    `${base}/:coordinationId/restore`,
    {
      onRequest,
      schema: { tags, params: coordinationParamsSchema, response: { 200: coordinationSchema, ...errors(400, 404, 409) } },
    },
    (request) => controller.restore(request, request.params),
  );

  app.delete(
    `${base}/:coordinationId`,
    { onRequest, schema: { tags, params: coordinationParamsSchema, response: { 204: noContent, ...errors(400, 404, 409) } } },
    async (request, reply) => {
      await controller.remove(request, request.params);
      return reply.code(204).send(null);
    },
  );

  app.get(
    `${base}/:coordinationId/manager-candidates`,
    {
      onRequest,
      schema: {
        tags,
        params: coordinationParamsSchema,
        querystring: managerCandidatesQuerySchema,
        response: { 200: managerCandidateListSchema, ...errors(400, 404, 409) },
      },
    },
    (request) => controller.candidates(request, request.params, request.query),
  );

  app.put(
    `${base}/:coordinationId/managers/:userId`,
    { onRequest, schema: { tags, params: managerParamsSchema, response: { 204: noContent, ...errors(400, 404, 409) } } },
    async (request, reply) => {
      await controller.assignManager(request, request.params);
      return reply.code(204).send(null);
    },
  );

  app.delete(
    `${base}/:coordinationId/managers/:userId`,
    { onRequest, schema: { tags, params: managerParamsSchema, response: { 204: noContent, ...errors(400) } } },
    async (request, reply) => {
      await controller.revokeManager(request, request.params);
      return reply.code(204).send(null);
    },
  );
};
