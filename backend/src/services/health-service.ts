import { DomainError } from "../lib/errors.js";

const READINESS_TIMEOUT_MS = 2000;

export interface ReadinessDeps {
  pingDatabase(): Promise<void>;
}

// Public endpoint that touches the database: never wait longer than the timeout.
export async function checkReadiness(deps: ReadinessDeps, timeoutMs = READINESS_TIMEOUT_MS): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("readiness check timed out")), timeoutMs);
  });

  try {
    await Promise.race([deps.pingDatabase(), timeout]);
  } catch (cause) {
    throw new DomainError("DATABASE_UNAVAILABLE", 503, "Serviço temporariamente indisponível.", { cause });
  } finally {
    clearTimeout(timer);
  }
}
