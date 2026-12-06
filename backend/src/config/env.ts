import { isIP } from "node:net";
import { z } from "zod";
import { parseMailbox } from "../domain/mail.js";

const httpUrl = z.url({ protocol: /^https?$/ });

// Entries accepted by Fastify's trustProxy (proxy-addr): a named range, or an IP / CIDR.
const PROXY_NAMES = new Set(["loopback", "linklocal", "uniquelocal"]);

function isProxyEntry(entry: string): boolean {
  if (PROXY_NAMES.has(entry)) return true;
  const [address = "", prefix, ...rest] = entry.split("/");
  if (rest.length > 0 || isIP(address) === 0) return false;
  if (prefix === undefined) return true;
  const max = isIP(address) === 4 ? 32 : 128;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= max;
}

// Empty means "trust nobody" (outside production). Entries are separated by commas.
function isProxyList(value: string): boolean {
  return value === "" || value.split(",").every((entry) => isProxyEntry(entry.trim()));
}

// A /0 range would make every client a trusted proxy.
function trustsEveryone(value: string): boolean {
  return value.split(",").some((entry) => entry.trim().endsWith("/0"));
}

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
  // Proxies whose X-Forwarded-For is believed: loopback, uniquelocal, linklocal, or IPs/CIDRs (comma separated).
  TRUST_PROXY: z.string().refine(isProxyList),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535),
  // true: implicit TLS (465); false: STARTTLS (required by the adapter in production).
  SMTP_SECURE: z.enum(["true", "false"]).transform((value) => value === "true"),
  // Both empty means no authentication (Mailpit); one empty and the other not is an error.
  SMTP_USER: z.string(),
  SMTP_PASSWORD: z.string(),
  MAIL_FROM: z.string().refine((value) => parseMailbox(value) !== null),
});

// Values of the .env.example files: fine for localhost, never for production.
const EXAMPLE_SECRET_PREFIX = "dev-only-";
const EXAMPLE_GOOGLE_ID_PREFIX = "seu-client-id";
const EXAMPLE_GOOGLE_SECRET = "seu-client-secret";
const EXAMPLE_DATABASE_PASSWORD = "gira_dev_password";

// Hosts and sender domains of the examples (Mailpit): a local collector, never a real SMTP server.
const EXAMPLE_SMTP_HOSTS = new Set(["mailpit", "localhost", "127.0.0.1", "::1", "[::1]"]);
const EXAMPLE_MAIL_DOMAIN = /\.(local|test)$/i;

const envSchemaWithRules = envSchema.superRefine((env, ctx) => {
  const refuse = (key: keyof typeof env, message: string) => ctx.addIssue({ code: "custom", path: [key], message });
  if ((env.SMTP_USER === "") !== (env.SMTP_PASSWORD === "")) {
    refuse(env.SMTP_USER === "" ? "SMTP_USER" : "SMTP_PASSWORD", "user and password must be set together");
  }
  if (env.NODE_ENV !== "production") return;
  if (env.TRUST_PROXY.trim() === "" || trustsEveryone(env.TRUST_PROXY)) refuse("TRUST_PROXY", "must name the proxy in production");
  if (env.SMTP_USER === "") refuse("SMTP_USER", "authentication is required in production");
  if (env.SMTP_PASSWORD === "") refuse("SMTP_PASSWORD", "authentication is required in production");
  if (EXAMPLE_SMTP_HOSTS.has(env.SMTP_HOST.toLowerCase())) refuse("SMTP_HOST", "example value in production");
  if (EXAMPLE_MAIL_DOMAIN.test(parseMailbox(env.MAIL_FROM)?.address ?? "")) refuse("MAIL_FROM", "example value in production");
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
