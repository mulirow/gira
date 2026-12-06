// The only shape of a message: no headers, cc, bcc, reply-to or attachments can be asked for.
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
}

// Port consumed by services; the SMTP adapter lives in lib/smtp-mailer.ts.
export interface Mailer {
  send(message: MailMessage): Promise<{ messageId: string }>;
}

// Fixed message and a short code only: the SMTP response, command and recipients never travel in the error.
export class MailDeliveryError extends Error {
  readonly code: string;

  constructor(code: string) {
    super("Falha ao enviar o e-mail.");
    this.name = "MailDeliveryError";
    this.code = code;
  }
}

// Characters that never belong in an address: separators, quotes, angle brackets, spaces, control and invisible.
const ADDRESS_FORBIDDEN = /[\s,;<>"\p{Cc}\p{Cf}]/u;
const ADDRESS_SHAPE = /^[^@]+@[^@]+\.[^@]+$/;
const MAX_ADDRESS_LENGTH = 254;

export function isMailAddress(value: string): boolean {
  return value.length <= MAX_ADDRESS_LENGTH && !ADDRESS_FORBIDDEN.test(value) && ADDRESS_SHAPE.test(value);
}

// "Name <a@b.c>" or "a@b.c": one mailbox, no line breaks.
export function parseMailbox(value: string): { name: string; address: string } | null {
  if (/[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const match = /^([^<>]*)<([^<>]+)>$/.exec(value.trim());
  const name = match ? (match[1] ?? "").trim() : "";
  const address = match ? (match[2] ?? "").trim() : value.trim();
  if (name.includes('"') || !isMailAddress(address)) return null;
  return { name, address };
}
