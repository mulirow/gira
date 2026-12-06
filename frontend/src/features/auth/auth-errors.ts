// Fixed texts only: nothing from the API or the URL is ever rendered.
export const GENERIC_ERROR = "Não foi possível concluir o acesso. Tente novamente.";
export const RATE_LIMIT_ERROR = "Muitas tentativas. Aguarde alguns minutos e tente de novo.";
export const UNAUTHORIZED_EMAIL_ERROR =
  "Não foi possível confirmar sua conta. Entre com uma conta institucional verificada.";
export const INVALID_LINK_LOGIN_ERROR = "Link inválido ou expirado. Entre para receber um novo.";
export const VERIFIED_MESSAGE = "E-mail confirmado. Entre com sua senha.";

type AuthFailure = { status?: number; code?: string } | null | undefined;

export function loginErrorMessage(error: AuthFailure): string {
  if (error?.status === 401) return "E-mail ou senha incorretos.";
  if (error?.status === 403 && error.code === "EMAIL_NOT_VERIFIED") {
    return "Confirme seu e-mail antes de entrar. Enviamos um novo link.";
  }
  if (error?.status === 429) return RATE_LIMIT_ERROR;
  return GENERIC_ERROR;
}

export function rateLimitOrGeneric(error: AuthFailure): string {
  return error?.status === 429 ? RATE_LIMIT_ERROR : GENERIC_ERROR;
}

export function isInvalidTokenError(error: AuthFailure): boolean {
  return error?.code === "INVALID_TOKEN";
}

// The ?error= value only picks one of these texts.
export function urlErrorMessage(code: string): string {
  if (code === "unauthorized_email") return UNAUTHORIZED_EMAIL_ERROR;
  const upper = code.toUpperCase();
  if (upper === "INVALID_TOKEN" || upper === "TOKEN_EXPIRED") return INVALID_LINK_LOGIN_ERROR;
  return GENERIC_ERROR;
}
