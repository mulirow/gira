import { fromNodeHeaders } from "better-auth/node";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Env } from "../config/env.js";
import { DomainError } from "../lib/errors.js";
import type { Auth } from "../lib/auth.js";
import type { Metrics } from "../lib/metrics.js";
import type { Actor } from "../policies/access-policy.js";

declare module "fastify" {
  interface FastifyRequest {
    actor?: Actor;
  }
  interface FastifyInstance {
    requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void>;
  }
}

const AUTH_PATH = "/api/auth";
const CLIENT_IP_HEADER = "x-gira-client-ip";
// Headers a client can forge to pick its own IP (and dodge or hijack rate limits).
const FORGEABLE_IP_HEADERS = ["x-forwarded-for", "x-real-ip", CLIENT_IP_HEADER];
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function requireActor(request: FastifyRequest): Actor {
  if (!request.actor) throw new DomainError("UNAUTHENTICATED", 401, "Faça login para continuar.");
  return request.actor;
}

function isAuthPath(url: string): boolean {
  const path = url.split("?")[0];
  return path === AUTH_PATH || path?.startsWith(`${AUTH_PATH}/`) === true;
}

function toWebRequest(request: FastifyRequest, baseUrl: string): Request {
  const headers = fromNodeHeaders(request.headers);
  for (const name of FORGEABLE_IP_HEADERS) headers.delete(name);
  headers.delete("content-length");
  headers.set(CLIENT_IP_HEADER, request.ip);

  const body = typeof request.body === "string" && !SAFE_METHODS.has(request.method) ? request.body : undefined;
  return new Request(new URL(request.url, baseUrl), { method: request.method, headers, body });
}

async function sendWebResponse(reply: FastifyReply, response: Response) {
  reply.status(response.status);
  for (const [name, value] of response.headers) {
    if (name !== "set-cookie" && name !== "content-length") reply.header(name, value);
  }
  const cookies = response.headers.getSetCookie();
  if (cookies.length > 0) reply.header("set-cookie", cookies);
  return reply.send(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
}

function registerAuthBridge(app: FastifyInstance, auth: Auth, env: Env, metrics: Metrics) {
  // Own context: better-auth receives the raw JSON text instead of a parsed object.
  app.register(async (scope) => {
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
      done(null, body);
    });
    scope.route({
      method: ["GET", "POST"],
      url: `${AUTH_PATH}/*`,
      schema: { hide: true },
      handler: async (request, reply) => {
        const response = await auth.handler(toWebRequest(request, env.BETTER_AUTH_URL));
        if (response.status === 429) metrics.countAuthRateLimited(request.url);
        return sendWebResponse(reply, response);
      },
    });
  });
}

// Our own routes need Origin protection: SameSite=Lax does not stop a request coming from another
// *.ufpe.br subdomain (same-site). better-auth only checks Origin when a cookie is sent, so a
// cookie-less POST to /api/auth (e.g. sign-in/social) from another origin would pass: refuse it here too.
function registerCsrfProtection(app: FastifyInstance, env: Env) {
  const allowedOrigins = new Set([new URL(env.FRONTEND_URL).origin, new URL(env.BETTER_AUTH_URL).origin]);

  app.addHook("onRequest", async (request) => {
    if (SAFE_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    // /api/auth: browsers always send Origin on POST; a missing one is left to better-auth.
    const mustHaveOrigin = !isAuthPath(request.url);
    const missing = origin === undefined && mustHaveOrigin;
    if (missing || (origin !== undefined && !allowedOrigins.has(origin))) {
      throw new DomainError("FORBIDDEN", 403, "Você não tem permissão para esta ação.");
    }
  });
}

function registerRequireAuth(app: FastifyInstance, auth: Auth) {
  app.decorateRequest("actor", undefined);
  app.decorate("requireAuth", async (request: FastifyRequest, reply: FastifyReply) => {
    // Read from the database on every request: logout and revocation take effect immediately.
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
    if (!session) throw new DomainError("UNAUTHENTICATED", 401, "Faça login para continuar.");

    request.actor = { userId: session.user.id, isAdmin: session.user.isAdmin === true };
    // The "request completed" line uses reply.log, so both loggers get the userId (internal id, no e-mail).
    request.log = request.log.child({ userId: session.user.id });
    reply.log = request.log;
  });
}

export function registerAuth(app: FastifyInstance, auth: Auth, env: Env, metrics: Metrics): void {
  // Only JSON bodies are accepted (Fastify also parses text/plain by default, which a cross-site form can send).
  app.removeContentTypeParser("text/plain");
  registerCsrfProtection(app, env);
  registerRequireAuth(app, auth);
  registerAuthBridge(app, auth, env, metrics);
}
