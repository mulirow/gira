import { checkReadiness } from "../services/health-service.js";

interface HealthControllerDeps {
  pingDatabase(): Promise<void>;
}

export function createHealthController(deps: HealthControllerDeps) {
  return {
    async ready() {
      await checkReadiness(deps);
      return { status: "ok" as const };
    },
  };
}

export type HealthController = ReturnType<typeof createHealthController>;
