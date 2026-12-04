import { z } from "zod";

// Closed charset: covers cuid, UUID and better-auth ids, and keeps control characters
// (e.g. \u0000, which Postgres rejects), "/" and ".." out of queries and logs.
export const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

// Output schema: plain z.object, so fields outside the contract are stripped when serializing.
export const errorResponseSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    details: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  })
  .meta({ id: "ErrorResponse" });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
