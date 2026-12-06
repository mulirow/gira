// Exact institutional domains. Only guides the user: the backend is the one that decides.
const INSTITUTIONAL_EMAIL = /^[^\s@\p{Cc}\p{Cf}]+@(?:ufpe\.br|cin\.ufpe\.br)$/u;

export function isInstitutionalEmail(email: string): boolean {
  return INSTITUTIONAL_EMAIL.test(email);
}
