import { z } from "zod";
import { idSchema, multilineTextSchema, singleLineTextSchema } from "@/lib/schemas";

export const operationalStatusSchema = z.enum(["AVAILABLE", "IN_MAINTENANCE", "BROKEN"]);
export type OperationalStatus = z.infer<typeof operationalStatusSchema>;

export const resourceDetailsSchema = z.object({
  name: singleLineTextSchema(2, 100),
  description: multilineTextSchema(2, 1000),
});
export type ResourceDetailsValues = z.infer<typeof resourceDetailsSchema>;

export const resourceCreateSchema = resourceDetailsSchema.extend({
  operationalStatus: operationalStatusSchema,
});
export type ResourceCreateValues = z.infer<typeof resourceCreateSchema>;

export type CatalogFilters = {
  coordinationId?: string;
  operationalStatus?: OperationalStatus;
};

// Invalid or unknown URL values mean "all": they are never sent to the backend.
export function parseCatalogFilters(params: URLSearchParams): CatalogFilters {
  const coordinationId = idSchema.safeParse(params.get("coordinationId"));
  const operationalStatus = operationalStatusSchema.safeParse(params.get("operationalStatus"));
  return {
    coordinationId: coordinationId.success ? coordinationId.data : undefined,
    operationalStatus: operationalStatus.success ? operationalStatus.data : undefined,
  };
}
