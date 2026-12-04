export const INSTITUTIONAL_DOMAINS: readonly string[] = ["ufpe.br", "cin.ufpe.br"];

// Returns the trimmed, lowercase e-mail, or null when the account may not use Gira.
// The domain is the part after the last "@" and must match exactly (no endsWith).
export function normalizeInstitutionalEmail(email: string, emailVerified: boolean): string | null {
  if (!emailVerified) return null;

  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf("@");
  if (at < 1) return null;

  return INSTITUTIONAL_DOMAINS.includes(normalized.slice(at + 1)) ? normalized : null;
}

// `hd` is the Google Workspace domain claim of the id_token.
export function isInstitutionalHostedDomain(hd: unknown): boolean {
  return typeof hd === "string" && INSTITUTIONAL_DOMAINS.includes(hd.toLowerCase());
}
