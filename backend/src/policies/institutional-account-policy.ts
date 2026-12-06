export const INSTITUTIONAL_DOMAINS: readonly string[] = ["ufpe.br", "cin.ufpe.br"];

// Returns the trimmed, lowercase e-mail when its domain is institutional, otherwise null.
// The domain is the part after the last "@" and must match exactly (no endsWith).
// It says nothing about verification: callers that need a verified e-mail use normalizeInstitutionalEmail.
export function normalizeInstitutionalDomainEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at < 1) return null;

  return INSTITUTIONAL_DOMAINS.includes(normalized.slice(at + 1)) ? normalized : null;
}

// Same as above, and the e-mail must also be verified by its provider.
export function normalizeInstitutionalEmail(email: string, emailVerified: boolean): string | null {
  return emailVerified ? normalizeInstitutionalDomainEmail(email) : null;
}

// `hd` is the Google Workspace domain claim of the id_token.
export function isInstitutionalHostedDomain(hd: unknown): boolean {
  return typeof hd === "string" && INSTITUTIONAL_DOMAINS.includes(hd.toLowerCase());
}
