import { describe, expect, it, vi } from "vitest";
import type { AdminBootstrapStore } from "../../src/domain/admin-bootstrap.js";
import { bootstrapFirstAdmin } from "../../src/services/admin-bootstrap-service.js";

function fakeDeps(result: Awaited<ReturnType<AdminBootstrapStore["promoteFirstAdmin"]>> = { ok: true, value: { userId: "u1" } }) {
  const admins = { promoteFirstAdmin: vi.fn(async () => result) };
  return { admins };
}

describe("bootstrapFirstAdmin", () => {
  it.each(["a@gmail.com", "a@sub.ufpe.br", "a@ufpe.br.evil.com", "a@ufpe.br@x.com", "sem-arroba", "@ufpe.br", ""])(
    "refuses %j as NOT_INSTITUTIONAL without calling the store",
    async (email) => {
      const deps = fakeDeps();
      await expect(bootstrapFirstAdmin(deps, email)).resolves.toEqual({ ok: false, reason: "NOT_INSTITUTIONAL" });
      expect(deps.admins.promoteFirstAdmin).not.toHaveBeenCalled();
    },
  );

  it.each([
    ["  Ana@UFPE.br ", "ana@ufpe.br"],
    ["bia@Cin.UFPE.br", "bia@cin.ufpe.br"],
  ])("normalizes case and spaces: %j -> %s", async (input, expected) => {
    const deps = fakeDeps();
    await expect(bootstrapFirstAdmin(deps, input)).resolves.toEqual({ ok: true, value: { userId: "u1" } });
    expect(deps.admins.promoteFirstAdmin).toHaveBeenCalledWith(expected);
  });

  it.each(["ALREADY_DONE", "USER_NOT_FOUND"] as const)("passes %s through", async (reason) => {
    const deps = fakeDeps({ ok: false, reason });
    await expect(bootstrapFirstAdmin(deps, "ana@ufpe.br")).resolves.toEqual({ ok: false, reason });
  });
});
