import type { FastifyRequest } from "fastify";
import type { CatalogFilters, NewResource, OperationalStatus } from "../domain/resource.js";
import type { Metrics } from "../lib/metrics.js";
import { DomainError } from "../lib/errors.js";
import { requireActor } from "../plugins/auth.js";
import * as service from "../services/resource-service.js";

// A write is logged only after it succeeded. Logs carry ids and the status, never names or descriptions.
type Event = "resource.created" | "resource.updated" | "resource.status_changed" | "resource.deleted";
interface EventFields {
  resourceId: string;
  coordinationId: string;
  operationalStatus?: OperationalStatus;
}

export function createResourcesController(deps: service.ResourceDeps, metrics: Pick<Metrics, "countAuthzDenied">) {
  function logEvent(request: FastifyRequest, event: Event, fields: EventFields) {
    request.log.info({ event, ...fields }, event);
  }

  // Denials are audited too (route and ids, no PII); the error still reaches the error handler.
  async function run<T>(
    request: FastifyRequest,
    ids: { resourceId?: string; coordinationId?: string },
    action: (actor: ReturnType<typeof requireActor>) => Promise<T>,
  ): Promise<T> {
    try {
      return await action(requireActor(request));
    } catch (error) {
      if (error instanceof DomainError && error.code === "FORBIDDEN") {
        metrics.countAuthzDenied();
        request.log.warn({ event: "authz.denied", route: request.routeOptions.url, ...ids }, "authz.denied");
      }
      throw error;
    }
  }

  return {
    catalog: (request: FastifyRequest, filters: CatalogFilters) =>
      run(request, {}, (actor) => service.listCatalog(deps, actor, filters)),

    managed: (request: FastifyRequest) => run(request, {}, (actor) => service.listManagedResources(deps, actor)),

    async create(request: FastifyRequest, body: NewResource) {
      const created = await run(request, { coordinationId: body.coordinationId }, (actor) =>
        service.createResource(deps, actor, body),
      );
      logEvent(request, "resource.created", { resourceId: created.id, coordinationId: created.coordinationId });
      return created;
    },

    async update(request: FastifyRequest, params: { resourceId: string }, body: { name: string; description: string }) {
      const updated = await run(request, params, (actor) =>
        service.updateResource(deps, actor, { resourceId: params.resourceId, ...body }),
      );
      logEvent(request, "resource.updated", { resourceId: updated.id, coordinationId: updated.coordinationId });
      return updated;
    },

    async updateStatus(request: FastifyRequest, params: { resourceId: string }, body: { operationalStatus: OperationalStatus }) {
      const updated = await run(request, params, (actor) =>
        service.updateResourceStatus(deps, actor, { resourceId: params.resourceId, ...body }),
      );
      logEvent(request, "resource.status_changed", {
        resourceId: updated.id,
        coordinationId: updated.coordinationId,
        operationalStatus: updated.operationalStatus,
      });
      return updated;
    },

    async remove(request: FastifyRequest, params: { resourceId: string }) {
      const { coordinationId } = await run(request, params, (actor) => service.deleteResource(deps, actor, params));
      logEvent(request, "resource.deleted", { resourceId: params.resourceId, coordinationId });
    },
  };
}

export type ResourcesController = ReturnType<typeof createResourcesController>;
