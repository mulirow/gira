import { checkReadiness, type ReadinessDeps } from "../services/health-service.js";

export function createHealthController(deps: ReadinessDeps) {
  return {
    async ready() {
      await checkReadiness(deps);
      return { status: "ok" as const };
    },
  };
}

export type HealthController = ReturnType<typeof createHealthController>;
