import { expect } from "@playwright/test";

const api = () => {
  const url = process.env.MAILPIT_API_URL;
  if (!url) throw new Error("Run `npm run test:e2e`: it starts Mailpit and sets MAILPIT_API_URL.");
  return url;
};

type Summary = { ID: string; Subject: string; Created: string };

async function messagesTo(address: string): Promise<Summary[]> {
  const response = await fetch(`${api()}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`);
  const body = (await response.json()) as { messages: Summary[] };
  return body.messages.sort((a, b) => b.Created.localeCompare(a.Created));
}

export async function countMessages(address: string, subject: string) {
  return (await messagesTo(address)).filter((message) => message.Subject === subject).length;
}

// Waits (polling, no sleeps) for the newest message with this subject and returns the link in its text body.
// Never logs the link: it carries a token.
export async function linkFromLatestMessage(address: string, subject: string, minimumCount = 1) {
  await expect.poll(() => countMessages(address, subject), { message: `e-mail "${subject}" chegou` }).toBeGreaterThanOrEqual(minimumCount);
  const [latest] = (await messagesTo(address)).filter((message) => message.Subject === subject);
  const detail = (await (await fetch(`${api()}/api/v1/message/${latest!.ID}`)).json()) as { Text: string };
  const link = /https?:\/\/\S+/.exec(detail.Text)?.[0];
  if (!link) throw new Error(`Nenhum link no e-mail "${subject}".`);
  return link;
}
