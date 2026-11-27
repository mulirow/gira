import { afterEach, beforeEach, expect, test, vi } from "vitest";

const betterAuth = vi.hoisted(() => vi.fn());

vi.mock("better-auth", () => ({ betterAuth }));
vi.mock("better-auth/adapters/prisma", () => ({ prismaAdapter: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

beforeEach(() => {
  vi.resetModules();
  betterAuth.mockReset();
  vi.stubEnv("BETTER_AUTH_SECRET", undefined);
  vi.stubEnv("NEXT_PHASE", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

test("exige segredo do Better Auth em execução", async () => {
  await expect(import("@/lib/auth")).rejects.toThrow("Set BETTER_AUTH_SECRET");
  expect(betterAuth).not.toHaveBeenCalled();
});

test("permite carregar a configuração na fase de build", async () => {
  vi.stubEnv("NEXT_PHASE", "phase-production-build");
  await import("@/lib/auth");

  expect(betterAuth).toHaveBeenCalledWith(expect.objectContaining({
    secret: undefined,
    emailAndPassword: { enabled: false },
  }));
});
