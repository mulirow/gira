import { DomainError } from "../lib/errors.js";

// Who is making the request. Built only from the session, never from client input.
export interface Actor {
  userId: string;
  isAdmin: boolean;
}

function forbidden(): DomainError {
  return new DomainError("FORBIDDEN", 403, "Você não tem permissão para esta ação.");
}

export function assertAdmin(actor: Actor): void {
  if (!actor.isAdmin) throw forbidden();
}

// Deny by default: an empty list never matches. Being an admin does not make someone a manager.
export function assertCoordinationManager(
  _actor: Actor,
  managedCoordinationIds: readonly string[],
  coordinationId: string,
): void {
  if (!managedCoordinationIds.includes(coordinationId)) throw forbidden();
}
