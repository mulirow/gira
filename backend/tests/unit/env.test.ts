import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

describe("loadEnv", () => {
  it("applies defaults", () => {
    expect(loadEnv({})).toEqual({
      NODE_ENV: "development",
      HOST: "0.0.0.0",
      PORT: 3333,
      LOG_LEVEL: "info",
    });
  });

  it("parses provided values", () => {
    const env = loadEnv({ NODE_ENV: "production", HOST: "127.0.0.1", PORT: "8080", LOG_LEVEL: "warn" });
    expect(env).toEqual({ NODE_ENV: "production", HOST: "127.0.0.1", PORT: 8080, LOG_LEVEL: "warn" });
  });

  it.each(["abc", "0", "65536", "1.5", ""])("rejects invalid PORT %j", (port) => {
    expect(() => loadEnv({ PORT: port })).toThrow(/PORT/);
  });

  it("rejects invalid NODE_ENV", () => {
    expect(() => loadEnv({ NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
  });

  it("rejects invalid LOG_LEVEL", () => {
    expect(() => loadEnv({ LOG_LEVEL: "verbose" })).toThrow(/LOG_LEVEL/);
  });

  it("lists every invalid key without echoing values", () => {
    const run = () => loadEnv({ PORT: "s3cr3t", LOG_LEVEL: "t0ps3cret" });
    expect(run).toThrow(/PORT/);
    expect(run).toThrow(/LOG_LEVEL/);
    expect(run).not.toThrow(/s3cr3t|t0ps3cret/);
  });
});
