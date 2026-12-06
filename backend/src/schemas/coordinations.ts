import { z } from "zod";
import { idSchema, singleLineTextSchema } from "./common.js";

export const coordinationNameSchema = singleLineTextSchema(2, 100);

// Input schemas are strict: unknown keys (isActive, id...) are a 400, never silently applied.
export const coordinationBodySchema = z.strictObject({ name: coordinationNameSchema });
export const coordinationParamsSchema = z.strictObject({ coordinationId: idSchema });
export const managerParamsSchema = z.strictObject({ coordinationId: idSchema, userId: idSchema });
export const managerCandidatesQuerySchema = z.strictObject({
  q: singleLineTextSchema(2, 100),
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
