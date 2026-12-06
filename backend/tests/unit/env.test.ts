import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const DATABASE_URL = "postgresql://user:pass@localhost:5432/gira";
const auth = {
  BETTER_AUTH_URL: "http://localhost:3333",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "client-id",
  GOOGLE_CLIENT_SECRET: "client-secret",
  FRONTEND_URL: "http://localhost:5173",
  TRUST_PROXY: "loopback",
};
const runtime = { NODE_ENV: "development", HOST: "127.0.0.1", PORT: "3333", LOG_LEVEL: "info" };
const smtp = {
  SMTP_HOST: "localhost",
  SMTP_PORT: "1025",
  SMTP_SECURE: "false",
  SMTP_USER: "",
  SMTP_PASSWORD: "",
  MAIL_FROM: "Gira <nao-responda@gira.local>",
};
const realSmtp = {
  SMTP_HOST: "smtp.ufpe.br",
  SMTP_USER: "usuario-smtp",
  SMTP_PASSWORD: "senha-smtp",
  MAIL_FROM: "Gira <nao-responda@gira.ufpe.br>",
};
const base = { ...runtime, DATABASE_URL, ...auth, ...smtp };

describe("loadEnv", () => {
  it("parses provided values", () => {
    const env = loadEnv({ ...base, NODE_ENV: "test", HOST: "127.0.0.1", PORT: "8080", LOG_LEVEL: "warn" });
    expect(env).toEqual({ ...base, NODE_ENV: "test", HOST: "127.0.0.1", PORT: 8080, LOG_LEVEL: "warn", SMTP_PORT: 1025, SMTP_SECURE: false });
  });

  it.each(["abc", "0", "65536", "1.5", ""])("rejects invalid PORT %j", (port) => {
    expect(() => loadEnv({ ...base, PORT: port })).toThrow(/PORT/);
  });

  it.each(Object.keys(runtime))("has no default: requires %s, citing only the key", (key) => {
    const rest: Record<string, string> = { ...base };
    delete rest[key];
    expect(() => loadEnv(rest)).toThrow(new RegExp(key));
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
    const production = { ...base, ...realSmtp, NODE_ENV: "production" };

    it("accepts https URLs", () => {
      expect(
        loadEnv({ ...production, BETTER_AUTH_URL: "https://gira.ufpe.br", FRONTEND_URL: "https://gira.ufpe.br" }).NODE_ENV,
      ).toBe("production");
    });

    const https = { BETTER_AUTH_URL: "https://gira.ufpe.br", FRONTEND_URL: "https://gira.ufpe.br" };
    const real = {
      BETTER_AUTH_SECRET: "real-secret-real-secret-real-secret-12",
      GOOGLE_CLIENT_ID: "123456-real.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "real-client-secret",
      DATABASE_URL: "postgresql://postgres:senha-real@db:5432/gira",
    };
    const example = {
      BETTER_AUTH_SECRET: "dev-only-change-me-0123456789abcdef0123456789abcdef",
      GOOGLE_CLIENT_ID: "seu-client-id.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "seu-client-secret",
      DATABASE_URL: "postgresql://postgres:gira_dev_password@db:5432/gira",
    };

    it("accepts real values", () => {
      expect(loadEnv({ ...production, ...https, ...real }).NODE_ENV).toBe("production");
    });

    it.each(Object.keys(example) as (keyof typeof example)[])(
      "refuses the example %s in production, but accepts it in development",
      (key) => {
        const env = { ...production, ...https, ...real, [key]: example[key] };
        expect(() => loadEnv(env)).toThrow(new RegExp(key));
        expect(() => loadEnv(env)).not.toThrow(/dev-only|seu-client|gira_dev_password/);
        expect(loadEnv({ ...env, NODE_ENV: "development" })[key]).toBe(example[key]);
      },
    );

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

describe("loadEnv SMTP keys", () => {
  it.each(Object.keys(smtp))("requires %s (empty user and password are allowed, absence is not)", (key) => {
    const rest: Record<string, string> = { ...base };
    delete rest[key];
    expect(() => loadEnv(rest)).toThrow(new RegExp(key));
  });

  it("parses the values", () => {
    expect(loadEnv({ ...base, SMTP_SECURE: "true", SMTP_PORT: "465" })).toMatchObject({ SMTP_SECURE: true, SMTP_PORT: 465 });
    expect(loadEnv(base)).toMatchObject({ SMTP_SECURE: false, SMTP_USER: "", SMTP_PASSWORD: "" });
  });

  it.each([["SMTP_PORT", "0"], ["SMTP_PORT", "abc"], ["SMTP_SECURE", "yes"], ["SMTP_HOST", ""]])("rejects %s=%j", (key, value) => {
    expect(() => loadEnv({ ...base, [key]: value })).toThrow(new RegExp(key));
  });

  it.each([
    "sem-arroba",
    "Gira <a@b.com> <c@d.com>",
    "a@b.com, c@d.com",
    "Gira <a@b.com>\r\nBcc: x@y.com",
    '"Gira" <a@b.com>',
    "",
  ])("rejects an invalid MAIL_FROM %j, citing only the key", (value) => {
    const run = () => loadEnv({ ...base, MAIL_FROM: value });
    expect(run).toThrow(/MAIL_FROM/);
  });

  it.each(["a@gira.ufpe.br", "Gira <nao-responda@gira.ufpe.br>"])("accepts MAIL_FROM %j", (value) => {
    expect(loadEnv({ ...base, MAIL_FROM: value }).MAIL_FROM).toBe(value);
  });

  it("requires user and password together, citing the empty one", () => {
    expect(() => loadEnv({ ...base, SMTP_USER: "u" })).toThrow(/SMTP_PASSWORD/);
    expect(() => loadEnv({ ...base, SMTP_PASSWORD: "p" })).toThrow(/SMTP_USER/);
    expect(loadEnv({ ...base, SMTP_USER: "u", SMTP_PASSWORD: "p" }).SMTP_USER).toBe("u");
  });

  describe("in production", () => {
    const production = {
      ...base,
      NODE_ENV: "production",
      BETTER_AUTH_URL: "https://gira.ufpe.br",
      FRONTEND_URL: "https://gira.ufpe.br",
      BETTER_AUTH_SECRET: "real-secret-real-secret-real-secret-12",
      GOOGLE_CLIENT_ID: "123456-real.apps.googleusercontent.com",
      GOOGLE_CLIENT_SECRET: "real-client-secret",
      DATABASE_URL: "postgresql://postgres:senha-real@db:5432/gira",
      SMTP_HOST: "smtp.ufpe.br",
      SMTP_PORT: "587",
      SMTP_USER: "usuario-smtp",
      SMTP_PASSWORD: "SENHA_SMTP_SENTINELA",
      MAIL_FROM: "Gira <nao-responda@gira.ufpe.br>",
    };

    it("accepts a real SMTP server with authentication (STARTTLS is enforced by the adapter)", () => {
      expect(loadEnv(production).NODE_ENV).toBe("production");
      expect(loadEnv({ ...production, SMTP_SECURE: "true", SMTP_PORT: "465" }).SMTP_SECURE).toBe(true);
    });

    it.each(["mailpit", "localhost", "127.0.0.1", "::1", "[::1]", "LOCALHOST"])("refuses the example host %s", (host) => {
      expect(() => loadEnv({ ...production, SMTP_HOST: host })).toThrow(/SMTP_HOST/);
    });

    it.each(["Gira <nao-responda@gira.local>", "nao-responda@gira.test", "a@GIRA.LOCAL"])("refuses the example sender %s", (from) => {
      expect(() => loadEnv({ ...production, MAIL_FROM: from })).toThrow(/MAIL_FROM/);
    });

    it("requires authentication, citing the empty keys", () => {
      expect(() => loadEnv({ ...production, SMTP_USER: "", SMTP_PASSWORD: "" })).toThrow(/SMTP_USER/);
      expect(() => loadEnv({ ...production, SMTP_USER: "", SMTP_PASSWORD: "" })).toThrow(/SMTP_PASSWORD/);
    });

    it("never echoes the SMTP password", () => {
      const run = () => loadEnv({ ...production, SMTP_HOST: "localhost" });
      expect(run).toThrow(/SMTP_HOST/);
      expect(run).not.toThrow(/SENTINELA|usuario-smtp/);
    });

    it("accepts the example values in development", () => {
      expect(loadEnv({ ...production, NODE_ENV: "development", SMTP_HOST: "mailpit", SMTP_USER: "", SMTP_PASSWORD: "", MAIL_FROM: "a@gira.local", BETTER_AUTH_URL: "http://localhost:5173" }).SMTP_HOST).toBe("mailpit");
    });
  });
});

describe("loadEnv TRUST_PROXY", () => {
  const production = {
    ...base,
    NODE_ENV: "production",
    BETTER_AUTH_URL: "https://gira.ufpe.br",
    FRONTEND_URL: "https://gira.ufpe.br",
    BETTER_AUTH_SECRET: "real-secret-real-secret-real-secret-12",
    GOOGLE_CLIENT_ID: "123456-real.apps.googleusercontent.com",
    GOOGLE_CLIENT_SECRET: "real-client-secret",
    DATABASE_URL: "postgresql://postgres:senha-real@db:5432/gira",
    ...realSmtp,
  };

  it("is required (absence is an error, empty is not outside production)", () => {
    const rest: Record<string, string> = { ...base };
    delete rest.TRUST_PROXY;
    expect(() => loadEnv(rest)).toThrow(/TRUST_PROXY/);
    expect(loadEnv({ ...base, TRUST_PROXY: "" }).TRUST_PROXY).toBe("");
  });

  it.each(["loopback", "uniquelocal", "linklocal", "10.0.0.0/8", "172.18.0.5", "::1", "fd00::/8", "loopback, 10.0.0.0/8"])(
    "accepts %j",
    (value) => {
      expect(loadEnv({ ...base, TRUST_PROXY: value }).TRUST_PROXY).toBe(value);
      expect(loadEnv({ ...production, TRUST_PROXY: value }).TRUST_PROXY).toBe(value);
    },
  );

  it.each(["true", "*", "2", "nginx", "10.0.0.0/33", "10.0.0.0/8/1", "loopback,,", "evil.example"])("rejects %j, citing only the key", (value) => {
    const run = () => loadEnv({ ...base, TRUST_PROXY: value });
    expect(run).toThrow(/TRUST_PROXY/);
    expect(run).not.toThrow(/evil\.example/);
  });

  it.each(["", "  ", "0.0.0.0/0", "::/0", "loopback,0.0.0.0/0"])("is refused in production: %j", (value) => {
    expect(() => loadEnv({ ...production, TRUST_PROXY: value })).toThrow(/TRUST_PROXY/);
  });
});
