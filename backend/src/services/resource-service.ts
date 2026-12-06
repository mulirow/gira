import type { Outcome } from "../domain/outcome.js";
import type {
  CatalogFilters,
  CatalogView,
  ManagedCoordinationView,
  NewResource,
  OperationalStatus,
  ResourceDetails,
  ResourceFailure,
  ResourceStore,
  ResourceView,
} from "../domain/resource.js";
import type { UserStore } from "../domain/user.js";
import { DomainError } from "../lib/errors.js";
import { assertCoordinationManager, type Actor } from "../policies/access-policy.js";

export interface ResourceDeps {
  resources: ResourceStore;
  users: Pick<UserStore, "managedCoordinationIds">;
}

// Messages never carry the name or description that the client sent.
const ERRORS: Record<ResourceFailure, { code: string; status: number; message: string }> = {
  NOT_FOUND: { code: "RESOURCE_NOT_FOUND", status: 404, message: "Recurso não encontrado." },
  COORDINATION_ARCHIVED: { code: "COORDINATION_ARCHIVED", status: 409, message: "A coordenação está arquivada." },
  NAME_TAKEN: {
    code: "RESOURCE_NAME_TAKEN",
    status: 409,
    message: "Já existe um recurso com esse nome nesta coordenação.",
  },
  HAS_BOOKINGS: {
    code: "RESOURCE_HAS_BOOKINGS",
    status: 409,
    message: "Este recurso não pode ser excluído porque possui histórico de reservas.",
  },
};

function domainError(reason: ResourceFailure): DomainError {
  const { code, status, message } = ERRORS[reason];
  return new DomainError(code, status, message);
}

function unwrap<T>(outcome: Outcome<T, ResourceFailure>): T {
  if (!outcome.ok) throw domainError(outcome.reason);
  return outcome.value;
}

export function listCatalog(deps: ResourceDeps, _actor: Actor, filters: CatalogFilters): Promise<CatalogView> {
  return deps.resources.catalog(filters);
}

export async function listManagedResources(deps: ResourceDeps, actor: Actor): Promise<ManagedCoordinationView[]> {
  const managedIds = await deps.users.managedCoordinationIds(actor.userId);
  return deps.resources.listManaged(managedIds);
}

// Creation: authorization comes first and says the same for a missing and for an unmanaged coordination.
export async function createResource(deps: ResourceDeps, actor: Actor, input: NewResource): Promise<ResourceView> {
  const managedIds = await deps.users.managedCoordinationIds(actor.userId);
  assertCoordinationManager(actor, managedIds, input.coordinationId);
  const outcome = await deps.resources.create(input);
  // Deleted between the check and the insert: the manager link is gone too, so it is a plain denial.
  if (!outcome.ok && outcome.reason === "NOT_FOUND") {
    assertCoordinationManager(actor, [], input.coordinationId);
  }
  return unwrap(outcome);
}

// The owner is the coordination of the resource read from the database, never a value from the client.
async function authorizeOwnedResource(deps: ResourceDeps, actor: Actor, resourceId: string): Promise<ResourceView> {
  const resource = await deps.resources.findById(resourceId);
  if (!resource) throw domainError("NOT_FOUND");
  const managedIds = await deps.users.managedCoordinationIds(actor.userId);
  assertCoordinationManager(actor, managedIds, resource.coordinationId);
  return resource;
}

export async function updateResource(
  deps: ResourceDeps,
  actor: Actor,
  input: ResourceDetails & { resourceId: string },
): Promise<ResourceView> {
  const { coordinationId } = await authorizeOwnedResource(deps, actor, input.resourceId);
  const { resourceId, ...details } = input;
  return unwrap(await deps.resources.update(resourceId, coordinationId, details));
}

export async function updateResourceStatus(
  deps: ResourceDeps,
  actor: Actor,
  input: { resourceId: string; operationalStatus: OperationalStatus },
): Promise<ResourceView> {
  const { coordinationId } = await authorizeOwnedResource(deps, actor, input.resourceId);
  return unwrap(await deps.resources.updateStatus(input.resourceId, coordinationId, input.operationalStatus));
}

export async function deleteResource(
  deps: ResourceDeps,
  actor: Actor,
  input: { resourceId: string },
): Promise<{ coordinationId: string }> {
  const { coordinationId } = await authorizeOwnedResource(deps, actor, input.resourceId);
  unwrap(await deps.resources.delete(input.resourceId, coordinationId));
  return { coordinationId };
}
