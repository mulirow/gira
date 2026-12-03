import { describe, expect, it } from "vitest";
import { DomainError } from "../../src/lib/errors.js";
import { checkReadiness } from "../../src/services/health-service.js";

describe("checkReadiness", () => {
  it("resolves when the database answers", async () => {
    await expect(checkReadiness({ pingDatabase: async () => undefined })).resolves.toBeUndefined();
  });

  it("throws DATABASE_UNAVAILABLE (503) when the ping fails, keeping the cause", async () => {
    const cause = new Error("connect ECONNREFUSED postgresql://u:SENHA_SENTINELA@h/db");
    const error = await checkReadiness({
      pingDatabase: async () => {
        throw cause;
      },
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DomainError);
    expect(error).toMatchObject({ code: "DATABASE_UNAVAILABLE", statusCode: 503, message: "Serviço temporariamente indisponível." });
    expect((error as DomainError).message).not.toContain("SENHA_SENTINELA");
    expect((error as DomainError).cause).toBe(cause);
  });

  it("turns a hung ping into 503 after the timeout", async () => {
    const started = Date.now();
    const error = await checkReadiness({ pingDatabase: () => new Promise<void>(() => undefined) }, 50).catch(
      (e: unknown) => e,
    );

    expect(error).toMatchObject({ code: "DATABASE_UNAVAILABLE", statusCode: 503 });
    expect(Date.now() - started).toBeLessThan(1000);
  });
});
