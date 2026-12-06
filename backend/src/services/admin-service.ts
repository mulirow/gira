import type { AdminChange, AdminStore, AdminUser } from "../domain/admin.js";
import type { Outcome } from "../domain/outcome.js";
import { DomainError } from "../lib/errors.js";
import { assertAdmin, type Actor } from "../policies/access-policy.js";
import { normalizeInstitutionalEmail } from "../policies/institutional-account-policy.js";

export interface AdminDeps {
  admins: AdminStore;
}

const ERRORS = {
  USER_NOT_FOUND: { code: "USER_NOT_FOUND", status: 404, message: "Usuário não encontrado." },
  LAST_ADMIN: { code: "LAST_ADMIN", status: 409, message: "O Gira precisa de pelo menos um administrador." },
  // Same answer as assertAdmin: the actor stopped being an admin while the request was in flight.
  FORBIDDEN: { code: "FORBIDDEN", status: 403, message: "Você não tem permissão para esta ação." },
} as const;

function unwrap<T>(outcome: Outcome<T, keyof typeof ERRORS>): T {
  if (outcome.ok) return outcome.value;
  const { code, status, message } = ERRORS[outcome.reason];
  throw new DomainError(code, status, message);
}

// Every function checks the actor first: before any read, and before saying whether the target exists.
export async function listAdmins(deps: AdminDeps, actor: Actor): Promise<AdminUser[]> {
  assertAdmin(actor);
  return deps.admins.listAdmins();
}

export async function searchUsers(deps: AdminDeps, actor: Actor, query: string): Promise<AdminUser[]> {
  assertAdmin(actor);
  return deps.admins.searchUsers(query);
}

// Only a verified user with an institutional e-mail can be promoted (same rule as the first admin).
const isInstitutional = (email: string) => normalizeInstitutionalEmail(email, true) !== null;

export async function grantAdmin(deps: AdminDeps, actor: Actor, userId: string): Promise<AdminChange> {
  assertAdmin(actor);
  return unwrap(await deps.admins.grantAdmin(actor.userId, userId, isInstitutional));
}

export async function revokeAdmin(deps: AdminDeps, actor: Actor, userId: string): Promise<AdminChange> {
  assertAdmin(actor);
  return unwrap(await deps.admins.revokeAdmin(actor.userId, userId));
}
