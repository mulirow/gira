import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AdminUsersController } from "../controllers/admin-users-controller.js";
import {
  adminActionBodySchema,
  adminUserListSchema,
  adminUserParamsSchema,
  adminUserSchema,
  searchUsersQuerySchema,
} from "../schemas/admin-users.js";
import { errorResponseSchema } from "../schemas/common.js";

const tags = ["admin-users"];
const errors = (...statuses: (400 | 404 | 409)[]) => ({
  401: errorResponseSchema,
  403: errorResponseSchema,
  ...Object.fromEntries(statuses.map((status) => [status, errorResponseSchema])),
});
// Every response carries e-mails: never cached by browsers or proxies.
const NO_STORE = "private, no-store";

export const adminUsersRoutes: FastifyPluginAsyncZod<{ controller: AdminUsersController }> = async (app, { controller }) => {
  const base = "/api/admin/users";
  // onRequest: anonymous requests get 401 before any body parsing or schema validation (no schema oracle).
  const onRequest = app.requireAuth;

  app.get(
    `${base}/admins`,
    { onRequest, schema: { tags, response: { 200: adminUserListSchema, ...errors() } } },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.list(request)),
  );

  app.get(
    base,
    { onRequest, schema: { tags, querystring: searchUsersQuerySchema, response: { 200: adminUserListSchema, ...errors(400) } } },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.search(request, request.query)),
  );

  app.put(
    `${base}/:userId/admin`,
    {
      onRequest,
      schema: {
        tags,
        params: adminUserParamsSchema,
        body: adminActionBodySchema,
        response: { 200: adminUserSchema, ...errors(400, 404) },
      },
    },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.grant(request, request.params)),
  );

  app.delete(
    `${base}/:userId/admin`,
    {
      onRequest,
      schema: {
        tags,
        params: adminUserParamsSchema,
        body: adminActionBodySchema,
        response: { 200: adminUserSchema, ...errors(400, 404, 409) },
      },
    },
    async (request, reply) => reply.header("cache-control", NO_STORE).send(await controller.revoke(request, request.params)),
  );
};
