import { DomainError } from "../lib/errors.js";
import type { Actor } from "../policies/access-policy.js";
import type { UserProfile } from "../repositories/user-repository.js";

interface MeDeps {
  findProfile(userId: string): Promise<UserProfile | null>;
}

export async function getMe(deps: MeDeps, actor: Actor): Promise<UserProfile> {
  const profile = await deps.findProfile(actor.userId);
  // A valid session for a user that no longer exists is treated as logged out.
  if (!profile) throw new DomainError("UNAUTHENTICATED", 401, "Faça login para continuar.");
  return profile;
}
