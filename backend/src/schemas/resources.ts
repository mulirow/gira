import { z } from "zod";
import { OPERATIONAL_STATUSES } from "../domain/resource.js";
import { idSchema, multilineTextSchema, singleLineTextSchema } from "./common.js";

const operationalStatusSchema = z.enum(OPERATIONAL_STATUSES);
const nameSchema = singleLineTextSchema(2, 100);
// The description may have line breaks; clients must show it as plain text.
const descriptionSchema = multilineTextSchema(2, 1000);

// Input schemas are strict: unknown keys (id, coordinationId on PATCH...) are a 400, never silently applied.
export const catalogQuerySchema = z.strictObject({
  coordinationId: idSchema.optional(),
  operationalStatus: operationalStatusSchema.optional(),
});
export const resourceParamsSchema = z.strictObject({ resourceId: idSchema });
export const createResourceBodySchema = z.strictObject({
  coordinationId: idSchema,
  name: nameSchema,
  description: descriptionSchema,
  operationalStatus: operationalStatusSchema,
});
export const updateResourceBodySchema = z.strictObject({ name: nameSchema, description: descriptionSchema });
export const updateResourceStatusBodySchema = z.strictObject({ operationalStatus: operationalStatusSchema });

// Output schemas: plain z.object, so anything outside the contract is stripped.
export const resourceSchema = z.object({
  id: z.string(),
  coordinationId: z.string(),
  name: z.string(),
  description: z.string(),
  operationalStatus: operationalStatusSchema,
});
const catalogResourceSchema = resourceSchema.extend({ coordinationName: z.string() });
const coordinationOptionSchema = z.object({ id: z.string(), name: z.string() });

export const catalogSchema = z.object({
  coordinations: z.array(coordinationOptionSchema),
  resources: z.array(catalogResourceSchema),
});
export const managedCoordinationListSchema = z.array(
  z.object({ coordination: coordinationOptionSchema, resources: z.array(resourceSchema) }),
);
