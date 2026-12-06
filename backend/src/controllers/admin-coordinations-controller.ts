import type { FastifyRequest } from "fastify";
import type { Metrics } from "../lib/metrics.js";
import { DomainError } from "../lib/errors.js";
import { requireActor } from "../plugins/auth.js";
import * as service from "../services/coordination-service.js";

// A write is logged only after it succeeded. Logs carry ids, never names, e-mails or search text.
type Event =
  | "coordination.created"
  | "coordination.updated"
  | "coordination.archived"
  | "coordination.restored"
  | "coordination.deleted"
  | "coordination.manager_assigned"
  | "coordination.manager_revoked";

export function createAdminCoordinationsController(deps: service.CoordinationDeps, metrics: Pick<Metrics, "countAuthzDenied">) {
  function logEvent(request: FastifyRequest, event: Event, ids: { coordinationId: string; managerId?: string }) {
    request.log.info({ event, ...ids }, event);
  }

  // Denials are audited too (no PII); the error still reaches the error handler.
  async function run<T>(request: FastifyRequest, action: (actor: ReturnType<typeof requireActor>) => Promise<T>): Promise<T> {
    try {
      return await action(requireActor(request));
    } catch (error) {
      if (error instanceof DomainError && error.code === "FORBIDDEN") {
        metrics.countAuthzDenied();
        request.log.warn({ event: "authz.denied", route: request.routeOptions.url }, "authz.denied");
      }
      throw error;
    }
  }

  return {
    list: (request: FastifyRequest) => run(request, (actor) => service.listCoordinations(deps, actor)),

    async create(request: FastifyRequest, body: { name: string }) {
      const created = await run(request, (actor) => service.createCoordination(deps, actor, body));
      logEvent(request, "coordination.created", { coordinationId: created.id });
      return created;
    },

    async rename(request: FastifyRequest, params: { coordinationId: string }, body: { name: string }) {
      const updated = await run(request, (actor) =>
        service.renameCoordination(deps, actor, { coordinationId: params.coordinationId, name: body.name }),
      );
      logEvent(request, "coordination.updated", { coordinationId: updated.id });
      return updated;
    },

    async archive(request: FastifyRequest, params: { coordinationId: string }) {
      const archived = await run(request, (actor) => service.archiveCoordination(deps, actor, params));
      logEvent(request, "coordination.archived", { coordinationId: archived.id });
      return archived;
    },

    async restore(request: FastifyRequest, params: { coordinationId: string }) {
      const restored = await run(request, (actor) => service.restoreCoordination(deps, actor, params));
      logEvent(request, "coordination.restored", { coordinationId: restored.id });
      return restored;
    },

    async remove(request: FastifyRequest, params: { coordinationId: string }) {
      await run(request, (actor) => service.deleteCoordination(deps, actor, params));
      logEvent(request, "coordination.deleted", { coordinationId: params.coordinationId });
    },

    candidates: (request: FastifyRequest, params: { coordinationId: string }, query: { q: string }) =>
      run(request, (actor) =>
        service.findManagerCandidates(deps, actor, { coordinationId: params.coordinationId, query: query.q }),
      ),

    async assignManager(request: FastifyRequest, params: { coordinationId: string; userId: string }) {
      await run(request, (actor) => service.assignManager(deps, actor, params));
      logEvent(request, "coordination.manager_assigned", { coordinationId: params.coordinationId, managerId: params.userId });
    },

    async revokeManager(request: FastifyRequest, params: { coordinationId: string; userId: string }) {
      await run(request, (actor) => service.revokeManager(deps, actor, params));
      logEvent(request, "coordination.manager_revoked", { coordinationId: params.coordinationId, managerId: params.userId });
    },
  };
}

export type AdminCoordinationsController = ReturnType<typeof createAdminCoordinationsController>;
