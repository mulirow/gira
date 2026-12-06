import type { FastifyRequest } from "fastify";
import type { Metrics } from "../lib/metrics.js";
import { DomainError } from "../lib/errors.js";
import { requireActor } from "../plugins/auth.js";
import type { Actor } from "../policies/access-policy.js";
import * as service from "../services/admin-service.js";

export function createAdminUsersController(deps: service.AdminDeps, metrics: Pick<Metrics, "countAuthzDenied">) {
  // Audit of denials and refusals: ids only, never names, e-mails or the search text.
  async function run<T>(request: FastifyRequest, ids: { targetUserId?: string }, action: (actor: Actor) => Promise<T>): Promise<T> {
    const actor = requireActor(request);
    try {
      return await action(actor);
    } catch (error) {
      if (error instanceof DomainError && error.code === "FORBIDDEN") {
        metrics.countAuthzDenied();
        request.log.warn({ event: "authz.denied", route: request.routeOptions.url, ...ids }, "authz.denied");
      }
      if (error instanceof DomainError && error.code === "LAST_ADMIN") {
        request.log.warn(
          { event: "admin.revoke_refused", reason: "LAST_ADMIN", userId: actor.userId, ...ids },
          "admin.revoke_refused",
        );
      }
      throw error;
    }
  }

  // Logged only after a real change; granting or revoking what is already so writes nothing and logs nothing.
  function logChange(request: FastifyRequest, event: "admin.granted" | "admin.revoked", targetUserId: string) {
    request.log.info({ event, userId: requireActor(request).userId, targetUserId }, event);
  }

  return {
    list: (request: FastifyRequest) => run(request, {}, (actor) => service.listAdmins(deps, actor)),

    search: (request: FastifyRequest, query: { q: string }) =>
      run(request, {}, (actor) => service.searchUsers(deps, actor, query.q)),

    async grant(request: FastifyRequest, params: { userId: string }) {
      const { user, changed } = await run(request, { targetUserId: params.userId }, (actor) =>
        service.grantAdmin(deps, actor, params.userId),
      );
      if (changed) logChange(request, "admin.granted", user.id);
      return user;
    },

    async revoke(request: FastifyRequest, params: { userId: string }) {
      const { user, changed } = await run(request, { targetUserId: params.userId }, (actor) =>
        service.revokeAdmin(deps, actor, params.userId),
      );
      if (changed) logChange(request, "admin.revoked", user.id);
      return user;
    },
  };
}

export type AdminUsersController = ReturnType<typeof createAdminUsersController>;
