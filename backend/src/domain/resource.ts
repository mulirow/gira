import type { Outcome } from "./outcome.js";

export const OPERATIONAL_STATUSES = ["AVAILABLE", "IN_MAINTENANCE", "BROKEN"] as const;
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number];

// "Sala" in the product; Resource in the code.
export interface ResourceView {
  id: string;
  coordinationId: string;
  name: string;
  description: string;
  operationalStatus: OperationalStatus;
}

export interface CatalogResource extends ResourceView {
  coordinationName: string;
}

export interface CatalogView {
  // Filter options: active coordinations with at least one resource (not narrowed by the filters).
  coordinations: { id: string; name: string }[];
  resources: CatalogResource[];
}

export interface CatalogFilters {
  coordinationId?: string;
  operationalStatus?: OperationalStatus;
}

export interface ManagedCoordinationView {
  coordination: { id: string; name: string };
  resources: ResourceView[];
}

export interface ResourceDetails {
  name: string;
  description: string;
}

export interface NewResource extends ResourceDetails {
  coordinationId: string;
  operationalStatus: OperationalStatus;
}

export type ResourceFailure = "NOT_FOUND" | "COORDINATION_ARCHIVED" | "NAME_TAKEN" | "HAS_BOOKINGS";

// Port consumed by the resource service and implemented by the repository.
// Writes by id also take the coordination that was authorized: the row must still belong to it.
export interface ResourceStore {
  catalog(filters: CatalogFilters): Promise<CatalogView>;
  listManaged(coordinationIds: readonly string[]): Promise<ManagedCoordinationView[]>;
  findById(id: string): Promise<ResourceView | null>;
  create(input: NewResource): Promise<Outcome<ResourceView, "NOT_FOUND" | "COORDINATION_ARCHIVED" | "NAME_TAKEN">>;
  update(id: string, coordinationId: string, details: ResourceDetails): Promise<Outcome<ResourceView, "NOT_FOUND" | "NAME_TAKEN">>;
  updateStatus(id: string, coordinationId: string, status: OperationalStatus): Promise<Outcome<ResourceView, "NOT_FOUND">>;
  delete(id: string, coordinationId: string): Promise<Outcome<null, "NOT_FOUND" | "HAS_BOOKINGS">>;
}
