import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const DATABASE_URL = "postgresql://user:pass@localhost:5432/gira";
const auth = {
  BETTER_AUTH_URL: "http://localhost:3333",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  FRONTEND_URL: "http://localhost:5173",
};
const base = { DATABASE_URL, ...auth };

describe("loadEnv", () => {
  it("applies defaults", () => {
    expect(loadEnv(base)).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3333,
      LOG_LEVEL: "info",
      ...base,
    });
  });

  it("parses provided values", () => {
    const env = loadEnv({ ...base, NODE_ENV: "test", HOST: "127.0.0.1", PORT: "8080", LOG_LEVEL: "warn" });
    expect(env).toEqual({ NODE_ENV: "test", HOST: "127.0.0.1", PORT: 8080, LOG_LEVEL: "warn", ...base });
  });

  it.each(["abc", "0", "65536", "1.5", ""])("rejects invalid PORT %j", (port) => {
    expect(() => loadEnv({ ...base, PORT: port })).toThrow(/PORT/);
  });

  it("rejects invalid NODE_ENV", () => {
    expect(() => loadEnv({ ...base, NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });

  it("rejects invalid LOG_LEVEL", () => {
    expect(() => loadEnv({ ...base, LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL/);
  });

  it("lists every invalid key without echoing values", () => {
    const run = () => loadEnv({ ...base, PORT: "s3cr3t", LOG_LEVEL: "t0ps3cret" });
    expect(run).toThrow(/PORT/);
    expect(run).toThrow(/LOG_LEVEL/);
    expect(run).not.toThrow(/s3cr3t|t0ps3cret/);
  });

  it("requires DATABASE_URL", () => {
    expect(() => loadEnv(auth)).toThrow(/DATABASE_URL/);
  });

  it.each(["mysql://u:p@h/db", "localhost:5432/gira", ""])("rejects invalid DATABASE_URL %j", (url) => {
    expect(() => loadEnv({ ...base, DATABASE_URL: url })).toThrow(/DATABASE_URL/);
  });

  it("accepts postgres:// and postgresql:// URLs", () => {
    expect(loadEnv({ ...base, DATABASE_URL: "postgres://u:p@h/db" }).DATABASE_URL).toBe("postgres://u:p@h/db");
    expect(loadEnv(base).DATABASE_URL).toBe(DATABASE_URL);
  });

  it("never echoes the DATABASE_URL value (password sentinel)", () => {
    const run = () => loadEnv({ ...base, DATABASE_URL: "mysql://user:SENHA_SENTINELA@host/db" });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).not.toThrow(/SENHA_SENTINELA/);
  });
});

describe("loadEnv auth keys", () => {
  it.each(Object.keys(auth))("requires %s", (key) => {
    const rest: Record<string, string> = { ...base };
    delete rest[key];
    expect(() => loadEnv(rest)).toThrow(new RegExp(key));
  });

  it.each(["BETTER_AUTH_URL", "FRONTEND_URL"])("rejects a %s that is not an http(s) URL", (key) => {
    expect(() => loadEnv({ ...base, [key]: "not a url" })).toThrow(new RegExp(key));
    expect(() => loadEnv({ ...base, [key]: "ftp://example.com" })).toThrow(new RegExp(key));
  });

  it("rejects a BETTER_AUTH_SECRET shorter than 32 characters without echoing it", () => {
    const run = () => loadEnv({ ...base, BETTER_AUTH_SECRET: "SEGREDO_CURTO" });
    expect(run).toThrow(/BETTER_AUTH_SECRET/);
    expect(run).not.toThrow(/SEGREDO_CURTO/);
  });

  it.each(["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"])("rejects an empty %s", (key) => {
    expect(() => loadEnv({ ...base, [key]: "" })).toThrow(new RegExp(key));
  });

  describe("in production", () => {
    const production = { ...base, NODE_ENV: "production" };

    it("accepts https URLs", () => {
      expect(
        loadEnv({ ...production, BETTER_AUTH_URL: "https://gira.ufpe.br", FRONTEND_URL: "https://gira.ufpe.br" }).NODE_ENV,
      ).toBe("production");
    });

    it.each(["BETTER_AUTH_URL", "FRONTEND_URL"])("requires https in %s, citing only the key", (key) => {
      const env = {
        ...production,
        BETTER_AUTH_URL: "https://gira.ufpe.br",
        FRONTEND_URL: "https://gira.ufpe.br",
        [key]: "http://host-secreto.example",
      };
      expect(() => loadEnv(env)).toThrow(new RegExp(key));
      expect(() => loadEnv(env)).not.toThrow(/host-secreto/);
    });
  });
});
