import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const DATABASE_URL = "postgresql://user:pass@localhost:5432/gira";

describe("loadEnv", () => {
  it("applies defaults", () => {
    expect(loadEnv({ DATABASE_URL })).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3333,
      LOG_LEVEL: "info",
      DATABASE_URL,
    });
  });

  it("parses provided values", () => {
    const env = loadEnv({ NODE_ENV: "production", HOST: "127.0.0.1", PORT: "8080", LOG_LEVEL: "warn", DATABASE_URL });
    expect(env).toEqual({ NODE_ENV: "production", HOST: "127.0.0.1", PORT: 8080, LOG_LEVEL: "warn", DATABASE_URL });
  });

  it.each(["abc", "0", "65536", "1.5", ""])("rejects invalid PORT %j", (port) => {
    expect(() => loadEnv({ DATABASE_URL, PORT: port })).toThrow(/PORT/);
  });

  it("rejects invalid NODE_ENV", () => {
    expect(() => loadEnv({ DATABASE_URL, NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });

  it("rejects invalid LOG_LEVEL", () => {
    expect(() => loadEnv({ DATABASE_URL, LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL/);
  });

  it("lists every invalid key without echoing values", () => {
    const run = () => loadEnv({ PORT: "s3cr3t", LOG_LEVEL: "t0ps3cret" });
    expect(run).toThrow(/PORT/);
    expect(run).toThrow(/LOG_LEVEL/);
    expect(run).not.toThrow(/s3cr3t|t0ps3cret/);
  });

  it("requires DATABASE_URL", () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it.each(["mysql://u:p@h/db", "localhost:5432/gira", ""])("rejects invalid DATABASE_URL %j", (url) => {
    expect(() => loadEnv({ DATABASE_URL: url })).toThrow(/DATABASE_URL/);
  });

  it("accepts postgres:// and postgresql:// URLs", () => {
    expect(loadEnv({ DATABASE_URL: "postgres://u:p@h/db" }).DATABASE_URL).toBe("postgres://u:p@h/db");
    expect(loadEnv({ DATABASE_URL }).DATABASE_URL).toBe(DATABASE_URL);
  });

  it("never echoes the DATABASE_URL value (password sentinel)", () => {
    const run = () => loadEnv({ DATABASE_URL: "mysql://user:SENHA_SENTINELA@host/db" });
    expect(run).toThrow(/DATABASE_URL/);
    expect(run).not.toThrow(/SENHA_SENTINELA/);
  });
});
