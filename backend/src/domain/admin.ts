import type { Outcome } from "./outcome.js";

// What the admin screens may see of a user: nothing beyond this (no image, sessions or accounts).
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
}

export interface AdminChange {
  user: AdminUser;
  // false: the user already had (or already lacked) the role, so nothing was written.
  changed: boolean;
}

// Port consumed by the admin service and implemented by the repository.
export interface AdminStore {
  listAdmins(): Promise<AdminUser[]>;
  searchUsers(query: string): Promise<AdminUser[]>;
  // Only an existing user with a verified e-mail that `canBeAdmin` accepts; anyone else is USER_NOT_FOUND.
  // FORBIDDEN: the actor lost the role between the request check and the write.
  grantAdmin(
    actorId: string,
    userId: string,
    canBeAdmin: (email: string) => boolean,
  ): Promise<Outcome<AdminChange, "USER_NOT_FOUND" | "FORBIDDEN">>;
  // Never leaves the system without an administrator, even under concurrent revocations.
  // FORBIDDEN: the actor is not among the admin rows locked by the transaction (revoked in the meantime).
  revokeAdmin(actorId: string, userId: string): Promise<Outcome<AdminChange, "USER_NOT_FOUND" | "LAST_ADMIN" | "FORBIDDEN">>;
}
