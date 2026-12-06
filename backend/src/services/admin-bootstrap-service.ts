import type { AdminBootstrapFailure, AdminBootstrapStore } from "../domain/admin-bootstrap.js";
import { fail, type Outcome } from "../domain/outcome.js";
import { normalizeInstitutionalEmail } from "../policies/institutional-account-policy.js";

export interface AdminBootstrapDeps {
  admins: AdminBootstrapStore;
}

export type AdminBootstrapRefusal = AdminBootstrapFailure | "NOT_INSTITUTIONAL";

// The e-mail must be institutional (exact domain) before the database is touched.
export async function bootstrapFirstAdmin(
  deps: AdminBootstrapDeps,
  email: string,
): Promise<Outcome<{ userId: string }, AdminBootstrapRefusal>> {
  const normalized = normalizeInstitutionalEmail(email, true);
  if (!normalized) return fail("NOT_INSTITUTIONAL");
  return deps.admins.promoteFirstAdmin(normalized);
}
