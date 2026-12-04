import { z } from "zod";

export const meResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  image: z.string().nullable(),
  isAdmin: z.boolean(),
  managedCoordinationIds: z.array(z.string()),
});
