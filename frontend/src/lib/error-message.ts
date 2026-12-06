import { ApiError } from "@/api/client";

export const GENERIC_ERROR_MESSAGE = "Não foi possível concluir a operação. Tente novamente.";

// Only domain errors (4xx with a backend code) show the backend message; anything else is generic.
export function errorMessage(error: unknown): string {
  if (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.code !== "UNKNOWN" &&
    error.message
  ) {
    return error.message;
  }
  return GENERIC_ERROR_MESSAGE;
}
