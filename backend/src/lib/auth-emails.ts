import type { MailMessage } from "../domain/mail.js";

export const VERIFICATION_VALIDITY_SECONDS = 60 * 60;

// Texts only carry the display name and the link. No e-mail address, id or token outside the link.
export function buildVerificationEmail(input: { to: string; name: string; url: string }): MailMessage {
  return {
    to: input.to,
    subject: "Confirme seu e-mail no Gira",
    text: [
      `Olá, ${input.name}.`,
      "",
      "Alguém pediu uma conta no Gira com este e-mail. Para confirmar, abra o link abaixo (vale por 1 hora):",
      input.url,
      "",
      "Se não foi você, não clique no link e ignore esta mensagem.",
    ].join("\n"),
  };
}

export function buildExistingAccountEmail(input: { to: string; name: string }): MailMessage {
  return {
    to: input.to,
    subject: "Você já tem conta no Gira",
    text: [
      `Olá, ${input.name}.`,
      "",
      "Alguém tentou criar uma conta no Gira com este e-mail, mas você já tem conta. Entre com Google ou com sua senha.",
      "",
      "Se não foi você, ignore esta mensagem. Nada mudou na sua conta.",
    ].join("\n"),
  };
}
