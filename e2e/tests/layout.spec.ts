import { expect, test } from "@playwright/test";
import { createBookingFixture, createUser } from "../support/fixtures.ts";
import { prisma, signInAs } from "../support/sessions.ts";

test.afterAll(() => prisma.$disconnect());

test("anônimo é levado ao login preservando o destino", async ({ page }) => {
  await page.goto("/bookings?resourceId=abc");
  await expect(page).toHaveURL(/\/login\?next=%2Fbookings%3FresourceId%3Dabc$/);
  await expect(page.getByRole("heading", { name: "Entrar no Gira" })).toBeVisible();
});

test("sem papel, as telas restritas voltam ao painel", async ({ page, context }) => {
  const user = await createUser();
  await signInAs(context, user.id);
  for (const path of ["/admin/coordinations", "/resources/manage", "/review"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard$/);
  }
});

const screens = [
  ["/login", "Entrar no Gira"],
  ["/dashboard", "Minhas solicitações"],
  ["/resources", "Catálogo de salas"],
  ["/resources/manage", "Gerenciar salas"],
  ["/admin/coordinations", "Coordenações e gestores"],
  ["/admin/users", "Administradores"],
  ["/bookings", "Solicitar reserva"],
  ["/review", "Solicitações de reserva"],
] as const;

test("as telas públicas de cadastro e recuperação não têm rolagem horizontal", async ({ page }) => {
  for (const path of ["/signup", "/forgot-password", "/reset-password"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page, path);
  }
});

test("nenhuma tela das 8 principais tem rolagem horizontal", async ({ page, context }) => {
  const { manager } = await createBookingFixture();
  await prisma.user.update({ where: { id: manager.id }, data: { isAdmin: true } });

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: screens[0][1] })).toBeVisible();
  await expectNoHorizontalScroll(page, "/login");

  await signInAs(context, manager.id);
  for (const [path, heading] of screens.slice(1)) {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await expectNoHorizontalScroll(page, path);
  }
});

async function expectNoHorizontalScroll(page: import("@playwright/test").Page, path: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `rolagem horizontal em ${path}`).toBeLessThanOrEqual(0);
}
