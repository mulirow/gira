import { describe, expect, it } from "vitest";
import { buildExistingAccountEmail, buildVerificationEmail } from "../../src/lib/auth-emails.js";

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
