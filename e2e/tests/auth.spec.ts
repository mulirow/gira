import { expect, test, type Page } from "@playwright/test";
import { createPasswordUser } from "../support/fixtures.ts";
import { countMessages, linkFromLatestMessage } from "../support/mailpit.ts";
import { prisma, uid } from "../support/sessions.ts";

test.afterAll(() => prisma.$disconnect());

const VERIFY_SUBJECT = "Confirme seu e-mail no Gira";
const RESET_SUBJECT = "Redefina sua senha no Gira";
const PASSWORD = "senha-segura-12345";

async function signInWithPassword(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(email);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
}

test("cadastro, confirmação pelo e-mail e login por senha", async ({ page }) => {
  const email = `cadastro.${uid()}@ufpe.br`;

  await page.goto("/signup");
  await page.getByRole("textbox", { name: "Nome", exact: true }).fill("Pessoa Nova");
  await page.getByRole("textbox", { name: "E-mail institucional" }).fill(email);
  await page.getByRole("textbox", { name: "Senha", exact: true }).fill(PASSWORD);
  await page.getByRole("textbox", { name: "Confirmar senha" }).fill(PASSWORD);
  await page.getByRole("button", { name: "Criar conta" }).click();
  await expect(page.getByRole("heading", { name: "Verifique seu e-mail" })).toBeVisible();
  await expect(page.getByText(email)).toBeVisible();

  // Signing in before confirming says so and sends a new link.
  await signInWithPassword(page, email, PASSWORD);
  await expect(page.getByText("Confirme seu e-mail antes de entrar. Enviamos um novo link.")).toBeVisible();
  const link = await linkFromLatestMessage(email, VERIFY_SUBJECT, 2);

  await page.goto(link);
  await expect(page).toHaveURL(/\/login\?verified=1/);
  await expect(page.getByText("E-mail confirmado. Entre com sua senha.")).toBeVisible();

  await signInWithPassword(page, email, PASSWORD);
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Minhas solicitações", level: 1 })).toBeVisible();
});

test("esqueci a senha: link com fragmento, nova senha, e o link não vale duas vezes", async ({ page }) => {
  const user = await createPasswordUser(PASSWORD);
  const newPassword = "outra-senha-forte-67890";

  await page.goto("/forgot-password");
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill(user.email);
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByText("Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha.")).toBeVisible();
  expect(await countMessages("nao.existe@ufpe.br", RESET_SUBJECT)).toBe(0);

  const link = await linkFromLatestMessage(user.email, RESET_SUBJECT);
  expect(new URL(link).hash).toMatch(/^#token=/);
  await page.goto(link);
  await expect(page.getByRole("heading", { name: /senha/i }).first()).toBeVisible();
  // The token leaves the address bar as soon as the screen loads.
  await expect.poll(() => new URL(page.url()).hash).toBe("");
  expect(page.url()).not.toContain("token");

  await page.getByRole("textbox", { name: "Nova senha", exact: true }).fill(newPassword);
  await page.getByRole("textbox", { name: "Confirmar nova senha" }).fill(newPassword);
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.getByText("Senha alterada. Entre com a nova senha.")).toBeVisible();

  await signInWithPassword(page, user.email, PASSWORD);
  await expect(page.getByText("E-mail ou senha incorretos.")).toBeVisible();
  await signInWithPassword(page, user.email, newPassword);
  await expect(page).toHaveURL(/\/dashboard$/);

  // The same link again: invalid, with a way to ask for a new one.
  await page.context().clearCookies();
  await page.goto(link);
  await page.getByRole("textbox", { name: "Nova senha", exact: true }).fill(newPassword + "x");
  await page.getByRole("textbox", { name: "Confirmar nova senha" }).fill(newPassword + "x");
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.getByText("Link inválido ou expirado.")).toBeVisible();
  await expect(page.getByRole("link", { name: /Esqueci a senha|nova senha|novo link/i })).toBeVisible();
});
