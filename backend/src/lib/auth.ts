import { createHash } from "node:crypto";
import { APIError, betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { createAuthMiddleware, isAPIError } from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import type { Env } from "../config/env.js";
import type { Mailer, MailMessage } from "../domain/mail.js";
import {
  isInstitutionalHostedDomain,
  normalizeInstitutionalDomainEmail,
  normalizeInstitutionalEmail,
} from "../policies/institutional-account-policy.js";
import type { PrismaClient } from "../repositories/prisma-client.js";
import {
  buildExistingAccountEmail,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildVerificationEmail,
  RESET_VALIDITY_SECONDS,
  VERIFICATION_VALIDITY_SECONDS,
} from "./auth-emails.js";

type AuthLogLevel = "debug" | "info" | "warn" | "error";
export type AuthLog = Record<AuthLogLevel, (obj: object, msg: string) => void>;

const REFUSED_MESSAGE = "Conta não autorizada.";
const INVALID_DATA_MESSAGE = "Dados inválidos.";
const LOGIN_RATE_LIMIT = { window: 60, max: 10 };
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 100;
const MAIL_THROTTLE_WINDOW_MS = 10 * 60 * 1000;
const MAIL_THROTTLE_MAX = 3;
const MAIL_THROTTLE_PRUNE_SIZE = 1000;
const SIGN_IN_FAILURE_MAX = 10;
const SIGN_IN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const TOO_MANY_ATTEMPTS_MESSAGE = "Muitas tentativas. Tente novamente mais tarde.";
const DEFAULT_CALLBACK = "/login?verified=1";
const INVALID_LINK_ERROR = "INVALID_TOKEN";
const RESET_PREFIX = "reset-password:";
const CALLBACK_PATHS = ["/sign-up/email", "/sign-in/email", "/send-verification-email"];

// Never include the e-mail in the refusal message.
function refuseAccount(): never {
  throw new APIError("FORBIDDEN", { message: REFUSED_MESSAGE });
}

function badRequest(): never {
  throw new APIError("BAD_REQUEST", { message: INVALID_DATA_MESSAGE });
}

// The callbackURL must stay inside the frontend: a single-slash path, no scheme, host or backslash.
function isRelativeCallback(value: unknown): boolean {
  return typeof value === "string" && /^\/(?![/\\])[^\u0000-\u001f\\]*$/.test(value);
}

// E-mail of a verification token that we signed and that has not expired. The signature must be checked
// first: trusting a forged payload would let anyone ask "is this e-mail a verified account?" (a 302 for
// verified e-mails versus better-auth's 401 for a bad token). Forged or expired tokens go on to better-auth.
async function emailInSignedToken(token: unknown, secret: string): Promise<string | null> {
  if (typeof token !== "string") return null;
  const payload: unknown = await verifyJWT(token, secret);
  return isRecord(payload) && typeof payload.email === "string" ? payload.email : null;
}

function withError(callbackURL: string, code: string): string {
  return `${callbackURL}${callbackURL.includes("?") ? "&" : "?"}error=${code}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

// Refuses bad sign-up data with 400 before better-auth runs: a 403 from the user-create hook would
// be turned into the generic "already exists" answer, and the caller would never learn why.
function validateSignUpBody(body: Record<string, unknown>): void {
  const { name, email, password } = body;
  if (typeof email !== "string" || normalizeInstitutionalDomainEmail(email) === null) badRequest();
  // Same rule as singleLineTextSchema: no control or invisible characters (line breaks, RLO, zero-width).
  if (typeof name !== "string" || /[\p{Cc}\p{Cf}]/u.test(name)) badRequest();
  const nameLength = name.trim().length;
  if (nameLength < MIN_NAME_LENGTH || nameLength > MAX_NAME_LENGTH) badRequest();
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) badRequest();
}

// At most MAIL_THROTTLE_MAX messages per recipient in the window, so the endpoints cannot be used to flood one inbox.
function createRecipientThrottle(now: () => number) {
  const sent = new Map<string, number[]>();
  return (recipient: string, kind: string): boolean => {
    const at = now();
    if (sent.size > MAIL_THROTTLE_PRUNE_SIZE) {
      for (const [key, times] of sent) if (times.every((time) => at - time >= MAIL_THROTTLE_WINDOW_MS)) sent.delete(key);
    }
    const key = `${kind}:${recipient.toLowerCase()}`;
    const recent = (sent.get(key) ?? []).filter((time) => at - time < MAIL_THROTTLE_WINDOW_MS);
    if (recent.length >= MAIL_THROTTLE_MAX) return false;
    sent.set(key, [...recent, at]);
    return true;
  };
}

// Failed password attempts per e-mail, so rotating IPs does not help guessing one account. The key is the
// submitted address, whether or not it has an account, and the refusal is identical for both.
function createSignInFailureLimiter(now: () => number) {
  const failures = new Map<string, number[]>();
  const recent = (key: string) => (failures.get(key) ?? []).filter((time) => now() - time < SIGN_IN_FAILURE_WINDOW_MS);
  return {
    isBlocked: (key: string) => recent(key).length >= SIGN_IN_FAILURE_MAX,
    recordFailure(key: string) {
      if (failures.size > MAIL_THROTTLE_PRUNE_SIZE) {
        for (const known of failures.keys()) if (recent(known).length === 0) failures.delete(known);
      }
      failures.set(key, [...recent(key), now()]);
    },
    clear: (key: string) => failures.delete(key),
  };
}

function signInKey(body: unknown): string | null {
  return isRecord(body) && typeof body.email === "string" ? body.email.trim().toLowerCase() : null;
}

function userIdOf(returned: unknown): string | null {
  if (!isRecord(returned) || !isRecord(returned.user)) return null;
  return typeof returned.user.id === "string" ? returned.user.id : null;
}

// Fire and forget: the response time must not depend on SMTP or on whether the account exists.
function sendInBackground(mailer: Mailer, message: MailMessage, event: string, log?: AuthLog): void {
  mailer.send(message).then(
    () => log?.info({ event }, "auth mail sent"),
    () => log?.error({ event: "mail.failed", kind: event }, "auth mail failed"),
  );
}

// A password account whose e-mail was never verified may belong to an attacker who typed the victim's address.
// When the real owner arrives through Google, that password must never become valid: delete the credential,
// replace the name and image with the ones from Google, and revoke every session, before the accounts are linked.
async function discardUnverifiedPasswordAccount(prisma: PrismaClient, email: string, profile: { name?: string; picture?: string }) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } });
  if (user === null || user.emailVerified) return;
  await prisma.$transaction([
    prisma.account.deleteMany({ where: { userId: user.id, providerId: "credential" } }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
    prisma.user.update({ where: { id: user.id }, data: { name: profile.name?.trim() || "Usuário", image: profile.picture ?? null } }),
  ]);
}

// The reset token is stored as a SHA-256 hash (prefix kept, so older tokens can still be found by prefix):
// a leaked database dump does not hand out tokens that are valid for 30 minutes.
function hashResetIdentifier(identifier: string): string {
  return RESET_PREFIX + createHash("sha256").update(identifier.slice(RESET_PREFIX.length)).digest("base64url");
}

// better-auth keeps older reset tokens valid; only the newest one may work.
async function discardOlderResetTokens(prisma: PrismaClient, userId: string, token: string) {
  const own = await prisma.verification.findFirst({ where: { identifier: hashResetIdentifier(RESET_PREFIX + token) } });
  if (own === null) return;
  await prisma.verification.deleteMany({
    where: { identifier: { startsWith: RESET_PREFIX }, value: userId, id: { not: own.id }, createdAt: { lte: own.createdAt } },
  });
}

// Whoever resets the password proved the mailbox. An account that was never verified may have been created
// by a third party: its name and image must not survive as if they were the owner's (same as the Google link).
async function markVerifiedAfterReset(prisma: PrismaClient, user: { id: string; email: string; emailVerified: boolean }) {
  const data = user.emailVerified ? {} : { emailVerified: true, name: user.email.split("@")[0] ?? "Usuário", image: null };
  await prisma.user.update({ where: { id: user.id }, data });
}

// This is the only place besides repositories/ that receives the Prisma client (better-auth needs it).
export function createAuth(env: Env, prisma: PrismaClient, mailer: Mailer, log?: AuthLog, now: () => number = Date.now) {
  const mayMail = createRecipientThrottle(now);
  const signInFailures = createSignInFailureLimiter(now);
  return betterAuth({
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [new URL(env.FRONTEND_URL).origin],
    database: prismaAdapter(prisma, { provider: "postgresql" }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      autoSignIn: false,
      // Existing e-mail: nothing changes; the owner is told, so the answer is the same as for a new account.
      onExistingUserSignUp: async ({ user }) => {
        if (mayMail(user.email, "exists")) sendInBackground(mailer, buildExistingAccountEmail({ to: user.email, name: user.name }), "auth.existing_account_notice", log);
      },
      resetPasswordTokenExpiresIn: RESET_VALIDITY_SECONDS,
      revokeSessionsOnPasswordReset: true,
      // The link is built here from FRONTEND_URL and the token only: never from better-auth's `url`, Host or redirectTo.
      sendResetPassword: async ({ user, token }) => {
        if (!mayMail(user.email, "reset")) return;
        const url = `${new URL(env.FRONTEND_URL).origin}/reset-password#token=${token}`;
        sendInBackground(mailer, buildPasswordResetEmail({ to: user.email, name: user.name, url }), "auth.password_reset_sent", log);
        discardOlderResetTokens(prisma, user.id, token).catch(() => log?.error({ event: "auth.reset_cleanup_failed" }, "reset token cleanup failed"));
      },
      // The user comes from the token, never from the body or a session.
      onPasswordReset: async ({ user }) => {
        await markVerifiedAfterReset(prisma, user);
        signInFailures.clear(user.email.trim().toLowerCase());
        if (mayMail(user.email, "changed")) sendInBackground(mailer, buildPasswordChangedEmail({ to: user.email, name: user.name }), "auth.password_changed_notice", log);
        log?.info({ event: "auth.password_reset", userId: user.id }, "password reset");
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      autoSignInAfterVerification: false,
      expiresIn: VERIFICATION_VALIDITY_SECONDS,
      sendVerificationEmail: async ({ user, url }) => {
        if (!mayMail(user.email, "verify")) return;
        sendInBackground(mailer, buildVerificationEmail({ to: user.email, name: user.name, url }), "auth.verification_sent", log);
      },
    },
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
        mapProfileToUser: async (profile) => {
          const email = normalizeInstitutionalEmail(profile.email, profile.email_verified);
          if (email === null || !isInstitutionalHostedDomain(profile.hd)) return { email: null };
          await discardUnverifiedPasswordAccount(prisma, email, profile);
          return { email };
        },
      },
    },
    // Google access/refresh tokens are stored encrypted (a leaked database dump cannot be replayed);
    // the id_token is not stored at all (see databaseHooks.account below).
    verification: {
      storeIdentifier: { default: "plain", overrides: { [RESET_PREFIX]: { hash: async (identifier) => hashResetIdentifier(identifier) } } },
    },
    account: {
      // Google proves the e-mail, so it links to the password account of the same e-mail (see discardUnverifiedPasswordAccount).
      // requireLocalEmailVerified is off because the unverified password account is discarded first, and Google's e-mail is verified.
      accountLinking: { enabled: true, trustedProviders: ["google"], allowDifferentEmails: false, requireLocalEmailVerified: false },
      encryptOAuthTokens: true,
    },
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
          // Only the domain is checked here: password accounts start unverified. Google's verified e-mail
          // and `hd` are required in mapProfileToUser.
          before: async (user, context) => {
            const email = normalizeInstitutionalDomainEmail(user.email);
            if (email === null) refuseAccount();
            const fromSignUp = context?.path === "/sign-up/email";
            // The sign-up form accepts no image; the name is stored trimmed.
            return { data: { ...user, email, ...(fromSignUp ? { image: null, name: user.name.trim() } : {}) } };
          },
          after: async (user) => {
            log?.info({ event: "auth.signed_up", userId: user.id }, "user created");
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
      "/forget-password",
      // Not used by Gira: session tokens in a response body, or ways to change a session or account.
      "/verify-password",
      "/update-session",
      "/delete-user/callback",
      "/list-sessions",
      "/revoke-session",
      "/revoke-sessions",
      "/revoke-other-sessions",
      "/list-accounts",
    ],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // disabledPaths compares the concrete path, so the parameterized reset link needs its own refusal.
        if (ctx.path === "/reset-password/:token") throw new APIError("NOT_FOUND");
        const body: unknown = ctx.body;
        if (CALLBACK_PATHS.includes(ctx.path) && isRecord(body) && body.callbackURL !== undefined && !isRelativeCallback(body.callbackURL)) {
          badRequest();
        }
        // A link whose e-mail is already verified was used before: answer with the error, never a silent success.
        if (ctx.path === "/verify-email") {
          const email = await emailInSignedToken(ctx.query?.token, ctx.context.secret);
          const user = email === null ? null : await ctx.context.internalAdapter.findUserByEmail(email);
          if (user?.user.emailVerified) {
            const callback: unknown = ctx.query?.callbackURL;
            throw ctx.redirect(withError(isRelativeCallback(callback) ? String(callback) : DEFAULT_CALLBACK, INVALID_LINK_ERROR));
          }
        }
        // The caller never picks where the link goes, and the token only travels in the POST body.
        if (ctx.path === "/request-password-reset" && isRecord(body) && body.redirectTo !== undefined) badRequest();
        if (ctx.path === "/reset-password" && ctx.query?.token !== undefined) badRequest();
        if (ctx.path === "/sign-in/email") {
          const key = signInKey(body);
          if (key !== null && signInFailures.isBlocked(key)) throw new APIError("TOO_MANY_REQUESTS", { message: TOO_MANY_ATTEMPTS_MESSAGE });
        }
        if (ctx.path === "/sign-up/email") {
          if (!isRecord(body)) badRequest();
          validateSignUpBody(body);
        }
        // Changing the password signs out every other device.
        if (ctx.path === "/change-password" && isRecord(body)) {
          return { context: { body: { ...body, revokeOtherSessions: true } } };
        }
        // The verification link always carries a relative callbackURL.
        if (CALLBACK_PATHS.includes(ctx.path) && isRecord(body) && body.callbackURL === undefined) {
          return { context: { body: { ...body, callbackURL: DEFAULT_CALLBACK } } };
        }
      }),
      // Same body for a new and an existing e-mail: the answer never tells them apart.
      after: createAuthMiddleware(async (ctx) => {
        const returned: unknown = ctx.context.returned;
        if (ctx.path === "/sign-in/email") {
          const key = signInKey(ctx.body);
          if (key === null) return;
          if (!isAPIError(returned)) signInFailures.clear(key);
          else if (returned.statusCode === 401) signInFailures.recordFailure(key);
          return;
        }
        if (isAPIError(returned)) return;
        // Logged for every well-formed request, whether or not the e-mail has an account.
        if (ctx.path === "/request-password-reset") {
          log?.info({ event: "auth.password_reset_requested" }, "password reset requested");
          return ctx.json({ status: true });
        }
        if (ctx.path === "/change-password") {
          log?.info({ event: "auth.password_changed", userId: userIdOf(returned) }, "password changed");
          const changed = isRecord(returned) && isRecord(returned.user) ? returned.user : null;
          if (changed && typeof changed.email === "string" && typeof changed.name === "string" && mayMail(changed.email, "changed")) {
            sendInBackground(mailer, buildPasswordChangedEmail({ to: changed.email, name: changed.name }), "auth.password_changed_notice", log);
          }
        }
        if (ctx.path === "/sign-up/email") return ctx.json({ status: true });
      }),
    },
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
        "/sign-in/email": LOGIN_RATE_LIMIT,
        "/sign-up/email": { window: 600, max: 5 },
        "/send-verification-email": { window: 600, max: 3 },
        "/verify-email": LOGIN_RATE_LIMIT,
        "/change-password": { window: 600, max: 5 },
        "/request-password-reset": { window: 600, max: 3 },
        "/reset-password": { window: 600, max: 5 },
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
