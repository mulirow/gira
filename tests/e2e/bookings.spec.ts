import { expect, test } from "@playwright/test";
import { bookingSessions, createBookingFixture, futureBookingPeriod, testPrisma } from "../support/booking-fixture";

test.afterAll(async () => {
  await testPrisma.$disconnect();
});

test("solicitante envia a reserva e acompanha a aprovação do gestor responsável", async ({ page, context }) => {
  const { requesterId, managerId, otherManagerId, coordination, resource } = await createBookingFixture();
  const sessions = await bookingSessions();
  const { startsAt, endsAt } = futureBookingPeriod();

  async function signInAs(userId: string) {
    await context.clearCookies();
    await context.addCookies(await sessions.getCookies({ userId }));
  }

  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);

  await signInAs(requesterId);
  await page.goto("/bookings");
  await page.getByRole("combobox", { name: /^Coordenação/ }).selectOption(coordination.id);
  await page.getByRole("combobox", { name: /^Recurso/ }).selectOption(resource.id);
  await page.getByLabel("Início", { exact: true }).fill(startsAt.toISOString().slice(0, 16));
  await page.getByLabel("Término", { exact: true }).fill(endsAt.toISOString().slice(0, 16));
  await page.getByRole("button", { name: "Enviar solicitação" }).click();
  await expect(page.getByText("Solicitação enviada com sucesso")).toBeVisible();
  const history = page.getByRole("region", { name: "Minhas solicitações" });
  await expect(history.getByText("Pendente", { exact: true })).toBeVisible();

  await signInAs(otherManagerId);
  await page.goto("/review");
  await expect(page.getByText("Nenhuma solicitação pendente")).toBeVisible();

  await signInAs(managerId);
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: resource.name })).toBeVisible();
  await page.getByRole("button", { name: "Aprovar", exact: true }).click();
  await expect(page.getByText("Solicitação aprovada")).toBeVisible();

  await signInAs(requesterId);
  await page.goto("/bookings");
  await expect(history.getByText("Aprovada", { exact: true })).toBeVisible();
});
