import { describe, expect, it } from "vitest";
import { buildExistingAccountEmail, buildPasswordChangedEmail, buildPasswordResetEmail, buildVerificationEmail } from "../../src/lib/auth-emails.js";

const url = "http://localhost:3333/api/auth/verify-email?token=TOKEN123&callbackURL=%2Flogin";

describe("auth e-mails", () => {
  it("verification: Portuguese, plain text, with the link, the 1 h validity and the warning", () => {
    const message = buildVerificationEmail({ to: "ana@ufpe.br", name: "Ana", url });
    expect(message).toMatchObject({ to: "ana@ufpe.br", subject: "Confirme seu e-mail no Gira" });
    expect(message.text).toContain(url);
    expect(message.text).toContain("1 hora");
    expect(message.text).toContain("Se não foi você, não clique");
    expect(message.text).not.toMatch(/<[a-z]/i);
  });

  it("verification: does not repeat the recipient address anywhere", () => {
    const message = buildVerificationEmail({ to: "ana@ufpe.br", name: "Ana", url });
    expect(message.text).not.toContain("ana@ufpe.br");
    expect(message.subject).not.toContain("ana");
  });

  it("existing account: tells the owner, has no link and no token", () => {
    const message = buildExistingAccountEmail({ to: "ana@ufpe.br", name: "Ana" });
    expect(message.subject).toBe("Você já tem conta no Gira");
    expect(message.text).toContain("Google");
    expect(message.text).not.toMatch(/https?:|token|ana@/i);
  });
});

describe("password e-mails", () => {
  const link = "http://localhost:5173/reset-password#token=ABC";

  it("reset: Portuguese, plain text, fragment link, 30 minutes and the ignore warning", () => {
    const message = buildPasswordResetEmail({ to: "ana@ufpe.br", name: "Ana", url: link });
    expect(message).toMatchObject({ to: "ana@ufpe.br", subject: "Redefina sua senha no Gira" });
    expect(message.text).toContain(link);
    expect(message.text).toContain("30 minutos");
    expect(message.text).toContain("sua senha atual continua valendo");
    expect(message.text).not.toMatch(/<[a-z]|ana@/i);
  });

  it("changed: no link, no token, tells how to recover", () => {
    const message = buildPasswordChangedEmail({ to: "ana@ufpe.br", name: "Ana" });
    expect(message.subject).toBe("Sua senha do Gira foi alterada");
    expect(message.text).toContain("Esqueci a senha");
    expect(message.text).not.toMatch(/https?:|token|ana@/i);
  });
});
