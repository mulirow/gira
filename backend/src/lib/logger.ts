import { randomUUID } from "node:crypto";
import type { Env } from "../config/env.js";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function buildLoggerOptions(env: Pick<Env, "NODE_ENV" | "LOG_LEVEL">) {
  return {
    level: env.LOG_LEVEL,
    base: { service: "gira-backend", env: env.NODE_ENV },
    redact: {
      paths: [
        "req.headers.cookie",
        "req.headers.authorization",
        'req.headers["proxy-authorization"]',
        'res.headers["set-cookie"]',
        "*.headers.cookie",
        "*.headers.authorization",
        '*.headers["set-cookie"]',
        "headers.cookie",
        "headers.authorization",
        'headers["set-cookie"]',
      ],
      censor: "[REDACTED]",
    },
  };
}

interface LoggedRequest {
  method?: string;
  url?: string;
  host?: string;
  ip?: string;
  socket?: { remotePort?: number };
}

// Same fields as Fastify's default serializer, minus the query string (it may carry tokens, e.g. OAuth `code`).
export function serializeRequest(request: LoggedRequest) {
  return {
    method: request.method,
    url: request.url?.split("?", 1)[0],
    host: request.host,
    remoteAddress: request.ip,
    remotePort: request.socket?.remotePort,
  };
}

export function genRequestId(req: { headers: Record<string, string | string[] | undefined> }): string {
  const header = req.headers["x-request-id"];
  if (typeof header === "string" && REQUEST_ID_PATTERN.test(header)) return header;
  return randomUUID();
}
