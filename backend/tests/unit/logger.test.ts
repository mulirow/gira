import { Writable } from "node:stream";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { buildLoggerOptions, genRequestId, serializeRequest } from "../../src/lib/logger.js";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  const logger = pino(buildLoggerOptions({ NODE_ENV: "test", LOG_LEVEL: "info" }), stream);
  return { logger, lines };
}

describe("buildLoggerOptions", () => {
  it("emits service and env and redacts sensitive headers", () => {
    const { logger, lines } = capture();
    logger.info({
      req: { headers: { cookie: "sid=abc", authorization: "Bearer tok", "proxy-authorization": "p", accept: "x" } },
      res: { headers: { "set-cookie": "sid=zzz" } },
    }, "hello");
    const out = JSON.parse(lines[0] ?? "{}");
    expect(out.service).toBe("gira-backend");
    expect(out.env).toBe("test");
    expect(out.req.headers.cookie).toBe("[REDACTED]");
    expect(out.req.headers.authorization).toBe("[REDACTED]");
    expect(out.req.headers["proxy-authorization"]).toBe("[REDACTED]");
    expect(out.res.headers["set-cookie"]).toBe("[REDACTED]");
    expect(out.req.headers.accept).toBe("x");
    expect(lines[0]).not.toMatch(/Bearer tok|sid=abc|sid=zzz/);
  });

  it("redacts headers logged outside req/res", () => {
    const { logger, lines } = capture();
    logger.info({ headers: { cookie: "sid=abc", authorization: "Bearer tok", "set-cookie": ["sid=zzz"], accept: "x" } }, "top");
    logger.info({ upstream: { headers: { cookie: "sid=abc", authorization: "Bearer tok", "set-cookie": ["sid=zzz"] } } }, "nested");
    for (const line of lines) {
      expect(line).not.toMatch(/Bearer tok|sid=abc|sid=zzz/);
      expect(line).toContain("[REDACTED]");
    }
    expect(JSON.parse(lines[0] ?? "{}").headers.accept).toBe("x");
  });

  it("uses LOG_LEVEL", () => {
    expect(buildLoggerOptions({ NODE_ENV: "test", LOG_LEVEL: "warn" }).level).toBe("warn");
  });
});

describe("serializeRequest", () => {
  it("drops the query string", () => {
    const out = serializeRequest({ method: "GET", url: "/cb?code=SECRET&state=x", host: "h", ip: "1.2.3.4" });
    expect(out).toEqual({ method: "GET", url: "/cb", host: "h", remoteAddress: "1.2.3.4", remotePort: undefined });
  });
});

describe("genRequestId", () => {
  const withHeader = (value?: string) => genRequestId({ headers: { "x-request-id": value } });
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-/;

  it("accepts a valid id", () => {
    expect(withHeader("abc-123_X.y")).toBe("abc-123_X.y");
    expect(withHeader("a".repeat(128))).toBe("a".repeat(128));
  });

  it.each(["a\r\nb", "a b", 'a"b', "idé", "a".repeat(129), "", "ok\n"])(
    "replaces invalid id %j",
    (value) => {
      expect(withHeader(value)).toMatch(uuid);
    },
  );

  it("generates one when missing", () => {
    expect(withHeader(undefined)).toMatch(uuid);
  });
});
