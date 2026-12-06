import { describe, expect, test } from "vitest";
import { forgotPasswordSchema, loginSchema, resetPasswordSchema, signupSchema } from "@/features/auth/auth-schemas";
import { isInstitutionalEmail } from "@/features/auth/institutional-email";

describe("isInstitutionalEmail", () => {
  test.each(["a@ufpe.br", "ana.silva@cin.ufpe.br"])("aceita %s", (email) => {
    expect(isInstitutionalEmail(email)).toBe(true);
  });

  test.each([
    "a@evil-ufpe.br",
    "a@ufpe.br.evil.com",
    "a@sub.ufpe.br",
    "a@UFPE.BR",
    "a@ufpе.br", // Cyrillic "е"
    " a@ufpe.br",
    "a@ufpe.br ",
    "a@ufpe.br\n",
    "a@ufpe.br\r\n@evil.com",
    "a b@ufpe.br",
    "a@@ufpe.br",
    "@ufpe.br",
    "a@gmail.com",
  ])("rejeita %j", (email) => {
    expect(isInstitutionalEmail(email)).toBe(false);
  });
});

const signup = { name: "Ana Silva", email: "ana@ufpe.br", password: "a".repeat(12), confirmPassword: "a".repeat(12) };

describe("signupSchema", () => {
  test("aceita dados válidos", () => {
    expect(signupSchema.safeParse(signup).success).toBe(true);
  });

  test("senha: 11 não, 12 e 128 sim, 129 não", () => {
    const ok = (n: number) => signupSchema.safeParse({ ...signup, password: "a".repeat(n), confirmPassword: "a".repeat(n) }).success;
    expect([ok(11), ok(12), ok(128), ok(129)]).toEqual([false, true, true, false]);
  });

  test("senha não é aparada nem normalizada", () => {
    const password = "  senha com espaços  ";
    const result = signupSchema.safeParse({ ...signup, password, confirmPassword: password });
    expect(result.success && result.data.password).toBe(password);
  });

  test("confirmação diferente falha no campo da confirmação", () => {
    const result = signupSchema.safeParse({ ...signup, confirmPassword: "b".repeat(12) });
    expect(result.error?.issues[0]?.path).toEqual(["confirmPassword"]);
  });

  test("nome: 1 caractere e quebra de linha falham", () => {
    expect(signupSchema.safeParse({ ...signup, name: "A" }).success).toBe(false);
    expect(signupSchema.safeParse({ ...signup, name: "Ana\nSilva" }).success).toBe(false);
  });

  test("e-mail fora do domínio falha", () => {
    expect(signupSchema.safeParse({ ...signup, email: "ana@gmail.com" }).success).toBe(false);
  });
});

test("login exige e-mail válido e senha", () => {
  expect(loginSchema.safeParse({ email: "x@gmail.com", password: "1" }).success).toBe(true);
  expect(loginSchema.safeParse({ email: "x", password: "1" }).success).toBe(false);
  expect(loginSchema.safeParse({ email: "x@y.com", password: "" }).success).toBe(false);
});

test("esqueci a senha exige e-mail válido", () => {
  expect(forgotPasswordSchema.safeParse({ email: "x@y.com" }).success).toBe(true);
  expect(forgotPasswordSchema.safeParse({ email: "" }).success).toBe(false);
});

test("nova senha segue os limites e a confirmação", () => {
  const valid = { password: "a".repeat(12), confirmPassword: "a".repeat(12) };
  expect(resetPasswordSchema.safeParse(valid).success).toBe(true);
  expect(resetPasswordSchema.safeParse({ ...valid, confirmPassword: "x" }).success).toBe(false);
  expect(resetPasswordSchema.safeParse({ password: "curta", confirmPassword: "curta" }).success).toBe(false);
});
