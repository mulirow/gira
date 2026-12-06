import type { Outcome } from "./outcome.js";

export type AdminBootstrapFailure = "ALREADY_DONE" | "USER_NOT_FOUND";

// Port consumed by the admin bootstrap service and implemented by the repository.
export interface AdminBootstrapStore {
  // Takes the one-time marker and promotes the verified user with this (already normalized) e-mail,
  // all in one transaction: on any failure nothing is written.
  promoteFirstAdmin(email: string): Promise<Outcome<{ userId: string }, AdminBootstrapFailure>>;
}
