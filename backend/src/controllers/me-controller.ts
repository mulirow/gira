import type { FastifyRequest } from "fastify";
import { requireActor } from "../plugins/auth.js";
import type { UserProfile } from "../repositories/user-repository.js";
import { getMe } from "../services/me-service.js";

interface MeControllerDeps {
  findProfile(userId: string): Promise<UserProfile | null>;
}

export function createMeController(deps: MeControllerDeps) {
  return {
    me(request: FastifyRequest) {
      return getMe(deps, requireActor(request));
    },
  };
}

export type MeController = ReturnType<typeof createMeController>;
