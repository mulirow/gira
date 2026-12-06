import { z } from "zod";
import { idSchema, singleLineTextSchema } from "./common.js";

// Input schemas are strict. The role actions carry no payload: the body may be absent or {}.
export const adminUserParamsSchema = z.strictObject({ userId: idSchema });
export const searchUsersQuerySchema = z.strictObject({ q: singleLineTextSchema(2, 100) });
export const adminActionBodySchema = z.strictObject({}).nullish();

// Output schemas: plain z.object, so only these fields leave the API.
export const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  isAdmin: z.boolean(),
});
export const adminUserListSchema = z.array(adminUserSchema);
