import { z } from "zod";

const httpUrl = z.url({ protocol: /^https?$/ });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace"])
    .default("info"),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
  BETTER_AUTH_URL: httpUrl,
  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  FRONTEND_URL: httpUrl,
});

const envSchemaWithRules = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== "production") return;
  // Secure session cookies need https end to end.
  for (const key of ["BETTER_AUTH_URL", "FRONTEND_URL"] as const) {
    if (!env[key].startsWith("https://")) {
      ctx.addIssue({ code: "custom", path: [key], message: "must use https in production" });
    }
  }
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchemaWithRules.safeParse(source);
  if (result.success) return result.data;

  // Only the keys are reported: zod messages/inputs may echo the raw value.
  const keys = [...new Set(result.error.issues.map((i) => i.path.join(".") || "(root)"))];
  throw new Error(`Invalid environment configuration: ${keys.join(", ")}`);
}
