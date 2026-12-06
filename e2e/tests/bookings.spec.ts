import { expect, test } from "@playwright/test";
import { createBookingFixture, futurePeriod } from "../support/fixtures.ts";
import { prisma, signInAs } from "../support/sessions.ts";

test.afterAll(() => prisma.$disconnect());

test("solicitante envia a reserva e acompanha a aprovação do gestor responsável", async ({ page, context }) => {
  const { requester, manager, otherManager, coordination, resource } = await createBookingFixture();
  const { startsAt, endsAt } = futurePeriod();
  // datetime-local takes wall-clock time in the browser zone (America/Recife, UTC-3, no DST).
  const local = (date: Date) => new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 16);

  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);

  await signInAs(context, requester.id);
  await page.goto("/bookings");
  await page.getByRole("combobox", { name: "Coordenação" }).selectOption(coordination.id);
  await page.getByRole("combobox", { name: "Sala" }).selectOption(resource.id);
  await page.getByLabel("Início", { exact: true }).fill(local(startsAt));
  await page.getByLabel("Término", { exact: true }).fill(local(endsAt));
  await page.getByRole("button", { name: "Enviar solicitação" }).click();
  await expect(page.getByText("Solicitação enviada com sucesso")).toBeVisible();
  const history = page.getByRole("region", { name: "Minhas solicitações" });
  await expect(history.getByText("Pendente", { exact: true })).toBeVisible();

  await signInAs(context, otherManager.id);
  await page.goto("/review");
  await expect(page.getByText("Nenhuma solicitação pendente")).toBeVisible();
  await expect(page.getByText(resource.name)).toHaveCount(0);

  await signInAs(context, manager.id);
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: resource.name })).toBeVisible();
  await page.getByRole("button", { name: `Aprovar solicitação de ${resource.name}` }).click();
  await expect(page.getByText("Solicitação aprovada")).toBeVisible();

  await signInAs(context, requester.id);
  await page.goto("/bookings");
  await expect(history.getByText("Aprovada", { exact: true })).toBeVisible();
});
