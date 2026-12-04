import { DomainError } from "../lib/errors.js";
import { assertAdmin, type Actor } from "../policies/access-policy.js";
import type { CoordinationRepository, CoordinationView, Person } from "../repositories/coordination-repository.js";
import type { UserRepository } from "../repositories/user-repository.js";

export interface CoordinationDeps {
  coordinations: CoordinationRepository;
  users: Pick<UserRepository, "exists">;
  now: () => Date;
}

type Reason =
  | "NOT_FOUND"
  | "ARCHIVED"
  | "NOT_ARCHIVED"
  | "NAME_TAKEN"
  | "HAS_ACTIVE_BOOKINGS"
  | "HAS_BOOKINGS"
  | "USER_NOT_FOUND";

// Messages never carry the name, e-mail or search text that the client sent.
const ERRORS: Record<Reason, { code: string; status: number; message: string }> = {
  NOT_FOUND: { code: "COORDINATION_NOT_FOUND", status: 404, message: "Coordenação não encontrada." },
  USER_NOT_FOUND: { code: "USER_NOT_FOUND", status: 404, message: "Usuário não encontrado." },
  ARCHIVED: { code: "COORDINATION_ARCHIVED", status: 409, message: "A coordenação está arquivada." },
  NOT_ARCHIVED: { code: "COORDINATION_NOT_ARCHIVED", status: 409, message: "A coordenação não está arquivada." },
  NAME_TAKEN: { code: "COORDINATION_NAME_TAKEN", status: 409, message: "Já existe uma coordenação com esse nome." },
  HAS_ACTIVE_BOOKINGS: {
    code: "COORDINATION_HAS_ACTIVE_BOOKINGS",
    status: 409,
    message:
      "A coordenação só pode ser arquivada quando as solicitações pendentes e as reservas em andamento ou futuras forem resolvidas.",
  },
  HAS_BOOKINGS: {
    code: "COORDINATION_HAS_BOOKINGS",
    status: 409,
    message: "Os recursos desta coordenação têm histórico de reservas. Use o arquivamento para preservar os registros.",
  },
};

function domainError(reason: Reason): DomainError {
  const { code, status, message } = ERRORS[reason];
  return new DomainError(code, status, message);
}

function unwrap<T>(outcome: { ok: true; value: T } | { ok: false; reason: Reason }): T {
  if (!outcome.ok) throw domainError(outcome.reason);
  return outcome.value;
}

// Every use case starts with assertAdmin, before any read: a non-admin gets 403 whether or not the id exists.

export async function listCoordinations(deps: CoordinationDeps, actor: Actor): Promise<CoordinationView[]> {
  assertAdmin(actor);
  return deps.coordinations.list();
}

export async function createCoordination(
  deps: CoordinationDeps,
  actor: Actor,
  input: { name: string },
): Promise<CoordinationView> {
  assertAdmin(actor);
  return unwrap(await deps.coordinations.create(input.name));
}

export async function renameCoordination(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string; name: string },
): Promise<CoordinationView> {
  assertAdmin(actor);
  return unwrap(await deps.coordinations.rename(input.coordinationId, input.name));
}

export async function archiveCoordination(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string },
): Promise<CoordinationView> {
  assertAdmin(actor);
  return unwrap(await deps.coordinations.archive(input.coordinationId, deps.now()));
}

export async function restoreCoordination(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string },
): Promise<CoordinationView> {
  assertAdmin(actor);
  return unwrap(await deps.coordinations.restore(input.coordinationId));
}

export async function deleteCoordination(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string },
): Promise<void> {
  assertAdmin(actor);
  unwrap(await deps.coordinations.delete(input.coordinationId));
}

async function requireActiveCoordination(deps: CoordinationDeps, coordinationId: string): Promise<void> {
  const coordination = await deps.coordinations.findById(coordinationId);
  if (!coordination) throw domainError("NOT_FOUND");
  if (!coordination.isActive) throw domainError("ARCHIVED");
}

export async function findManagerCandidates(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string; query: string },
): Promise<Person[]> {
  assertAdmin(actor);
  await requireActiveCoordination(deps, input.coordinationId);
  return deps.coordinations.searchManagerCandidates(input.coordinationId, input.query);
}

export async function assignManager(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string; userId: string },
): Promise<void> {
  assertAdmin(actor);
  await requireActiveCoordination(deps, input.coordinationId);
  if (!(await deps.users.exists(input.userId))) throw domainError("USER_NOT_FOUND");
  // The checks above give clear errors; the repository repeats them under a row lock for concurrent changes.
  unwrap(await deps.coordinations.assignManager(input.coordinationId, input.userId));
}

export async function revokeManager(
  deps: CoordinationDeps,
  actor: Actor,
  input: { coordinationId: string; userId: string },
): Promise<void> {
  assertAdmin(actor);
  await deps.coordinations.revokeManager(input.coordinationId, input.userId);
}
