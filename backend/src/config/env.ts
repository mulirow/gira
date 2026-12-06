import { z } from "zod";

const httpUrl = z.url({ protocol: /^https?$/ });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]),
  HOST: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]),
  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//),
  BETTER_AUTH_URL: httpUrl,
  BETTER_AUTH_SECRET: z.string().min(32),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  FRONTEND_URL: httpUrl,
});

// Values of the .env.example files: fine for localhost, never for production.
const EXAMPLE_SECRET_PREFIX = "dev-only-";
const EXAMPLE_GOOGLE_ID_PREFIX = "seu-client-id";
const EXAMPLE_GOOGLE_SECRET = "seu-client-secret";
const EXAMPLE_DATABASE_PASSWORD = "gira_dev_password";

const envSchemaWithRules = envSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== "production") return;
  const refuse = (key: keyof typeof env, message: string) => ctx.addIssue({ code: "custom", path: [key], message });
  // Secure session cookies need https end to end.
  for (const key of ["BETTER_AUTH_URL", "FRONTEND_URL"] as const) {
    if (!env[key].startsWith("https://")) refuse(key, "must use https in production");
  }
  if (env.BETTER_AUTH_SECRET.startsWith(EXAMPLE_SECRET_PREFIX)) refuse("BETTER_AUTH_SECRET", "example value in production");
  if (env.GOOGLE_CLIENT_ID.startsWith(EXAMPLE_GOOGLE_ID_PREFIX)) refuse("GOOGLE_CLIENT_ID", "example value in production");
  if (env.GOOGLE_CLIENT_SECRET === EXAMPLE_GOOGLE_SECRET) refuse("GOOGLE_CLIENT_SECRET", "example value in production");
  if (env.DATABASE_URL.includes(`:${EXAMPLE_DATABASE_PASSWORD}@`)) refuse("DATABASE_URL", "example value in production");
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchemaWithRules.safeParse(source);
  if (result.success) return result.data;

  // Only the keys are reported: zod messages/inputs may echo the raw value.
  const keys = [...new Set(result.error.issues.map((i) => i.path.join(".") || "(root)"))];
  throw new Error(`Invalid environment configuration: ${keys.join(", ")}`);
}
