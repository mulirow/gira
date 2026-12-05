import type { FastifyRequest } from "fastify";
import { requireActor } from "../plugins/auth.js";
import { getMe, type MeDeps } from "../services/me-service.js";

export function createMeController(deps: MeDeps) {
  return {
    me(request: FastifyRequest) {
      return getMe(deps, requireActor(request));
    },
  };
}

export type MeController = ReturnType<typeof createMeController>;
