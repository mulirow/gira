import type { Outcome } from "./outcome.js";

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface CoordinationView {
  id: string;
  name: string;
  isActive: boolean;
  resourceCount: number;
  managers: Person[];
}

export type CoordinationFailure =
  | "NOT_FOUND"
  | "ARCHIVED"
  | "NOT_ARCHIVED"
  | "NAME_TAKEN"
  | "HAS_ACTIVE_BOOKINGS"
  | "HAS_BOOKINGS"
  | "USER_NOT_FOUND";

// Port consumed by the coordination service and implemented by the repository.
export interface CoordinationStore {
  list(): Promise<CoordinationView[]>;
  findById(id: string): Promise<CoordinationView | null>;
  create(name: string): Promise<Outcome<CoordinationView, "NAME_TAKEN">>;
  rename(id: string, name: string): Promise<Outcome<CoordinationView, "NOT_FOUND" | "ARCHIVED" | "NAME_TAKEN">>;
  archive(id: string, now: Date): Promise<Outcome<CoordinationView, "NOT_FOUND" | "ARCHIVED" | "HAS_ACTIVE_BOOKINGS">>;
  restore(id: string): Promise<Outcome<CoordinationView, "NOT_FOUND" | "NOT_ARCHIVED">>;
  delete(id: string): Promise<Outcome<null, "NOT_FOUND" | "HAS_BOOKINGS">>;
  assignManager(id: string, userId: string): Promise<Outcome<null, "NOT_FOUND" | "ARCHIVED" | "USER_NOT_FOUND">>;
  revokeManager(id: string, userId: string): Promise<void>;
  searchManagerCandidates(id: string, query: string): Promise<Person[]>;
}
