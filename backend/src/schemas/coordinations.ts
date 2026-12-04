import { z } from "zod";
import { idSchema } from "./common.js";

// Control and invisible characters (newline, \u0000, zero-width space, RLO...) never belong in names or searches.
const VISIBLE_TEXT = /^[^\p{Cc}\p{Cf}]+$/u;
const VISIBLE_TEXT_MESSAGE = "Não pode conter caracteres de controle ou invisíveis.";

export const coordinationNameSchema = z.string().trim().min(2).max(100).regex(VISIBLE_TEXT, VISIBLE_TEXT_MESSAGE);

// Input schemas are strict: unknown keys (isActive, id...) are a 400, never silently applied.
export const coordinationBodySchema = z.strictObject({ name: coordinationNameSchema });
export const coordinationParamsSchema = z.strictObject({ coordinationId: idSchema });
export const managerParamsSchema = z.strictObject({ coordinationId: idSchema, userId: idSchema });
export const managerCandidatesQuerySchema = z.strictObject({
  q: z.string().trim().min(2).max(100).regex(VISIBLE_TEXT, VISIBLE_TEXT_MESSAGE),
});

// Output schemas: plain z.object, so anything outside the contract is stripped.
const managerSchema = z.object({ id: z.string(), name: z.string(), email: z.string() });

export const coordinationSchema = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean(),
  resourceCount: z.number().int(),
  managers: z.array(managerSchema),
});
export const coordinationListSchema = z.array(coordinationSchema);
export const managerCandidateListSchema = z.array(managerSchema);
