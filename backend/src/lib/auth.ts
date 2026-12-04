import { APIError, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import type { Env } from "../config/env.js";
import { isInstitutionalHostedDomain, normalizeInstitutionalEmail } from "../policies/institutional-account-policy.js";
import type { PrismaClient } from "../repositories/prisma-client.js";

type AuthLogLevel = "debug" | "info" | "warn" | "error";
export type AuthLog = Record<AuthLogLevel, (obj: object, msg: string) => void>;

const REFUSED_MESSAGE = "Conta não autorizada.";
const LOGIN_RATE_LIMIT = { window: 60, max: 10 };

// Never include the e-mail in the refusal message.
function refuseAccount(): never {
  throw new APIError("FORBIDDEN", { message: REFUSED_MESSAGE });
}

// This is the only place besides repositories/ that receives the Prisma client (better-auth needs it).
export function createAuth(env: Env, prisma: PrismaClient, log?: AuthLog) {
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(env.FRONTEND_URL).origin],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: "select_account",
        // Sign-in with a client-supplied id_token would skip the domain checks below.
        disableIdTokenSignIn: true,
        // Runs on every Google callback: `hd` (Workspace) and the e-mail domain must both be institutional.
        // A refused profile gets no e-mail: better-auth then redirects to errorCallbackURL
        // (error=email_not_found) without creating a user, account or session. Throwing here would
        // answer 403 instead of redirecting.
        mapProfileToUser: (profile) => {
          const email = normalizeInstitutionalEmail(profile.email, profile.email_verified);
          if (email === null || !isInstitutionalHostedDomain(profile.hd)) return { email: null };
          return { email };
        },
      },
    },
    // Google access/refresh tokens are stored encrypted (a leaked database dump cannot be replayed);
    // the id_token is not stored at all (see databaseHooks.account below).
    account: { accountLinking: { enabled: false }, encryptOAuthTokens: true },
    user: {
      additionalFields: {
        isAdmin: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    databaseHooks: {
      // encryptOAuthTokens covers the access and refresh tokens only; the id_token (a signed JWT with
      // the user's e-mail) would be stored in plain text, and nothing here needs it. Do not keep it.
      account: {
        create: { before: async (account) => ({ data: { ...account, idToken: null } }) },
        update: { before: async (account) => ({ data: { ...account, idToken: null } }) },
      },
      user: {
        create: {
          before: async (user) => {
            const email = normalizeInstitutionalEmail(user.email, user.emailVerified);
            if (email === null) refuseAccount();
            return { data: { ...user, email } };
          },
        },
      },
    },
    // Paths that would let someone attach another identity to an institutional user or change its data.
    disabledPaths: [
      "/link-social",
      "/unlink-account",
      "/update-user",
      "/change-email",
      "/delete-user",
      "/get-access-token",
      "/refresh-token",
      "/account-info",
    ],
    advanced: {
      // The Fastify bridge overwrites this header with request.ip; the client cannot choose it.
      ipAddress: { ipAddressHeaders: ["x-gira-client-ip"] },
      useSecureCookies: env.NODE_ENV === "production",
      // false (not omitted): by default better-auth skips the Origin/callbackURL checks when NODE_ENV=test.
      disableOriginCheck: false,
      disableCSRFCheck: false,
    },
    rateLimit: {
      enabled: true,
      customRules: {
        "/sign-in/social": LOGIN_RATE_LIMIT,
        "/callback/*": LOGIN_RATE_LIMIT,
      },
    },
    // Only the message is forwarded: `args` may carry user, e-mail or token data.
    logger: {
      level: "warn",
      log: (level, message) => {
        if (level === "debug" || level === "info" || level === "warn" || level === "error") {
          log?.[level]({ event: "auth" }, message);
        }
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
