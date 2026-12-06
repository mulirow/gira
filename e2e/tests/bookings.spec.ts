import { expect, test, type Page } from "@playwright/test";
import { createBookingFixture } from "../support/fixtures.ts";
import { loadE2eEnv } from "../support/env.ts";
import { prisma, signInAs } from "../support/sessions.ts";

test.afterAll(() => prisma.$disconnect());

const DAY_MS = 24 * 60 * 60 * 1000;
const dayFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const titleFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

// A calendar day in Recife (UTC-3, no DST), `ahead` days from today, as a Date at 00:00 UTC (only its date matters).
function localDay(ahead: number) {
  const recifeNow = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return new Date(Date.UTC(recifeNow.getUTCFullYear(), recifeNow.getUTCMonth(), recifeNow.getUTCDate()) + ahead * DAY_MS);
}

async function pickDay(page: Page, day: Date) {
  const button = page.getByRole("button", { name: new RegExp(`^${dayFormat.format(day)}`) });
  if ((await button.count()) === 0) await page.getByRole("button", { name: "Próximo mês" }).click();
  await button.click();
}

async function fillTimes(page: Page, day: Date, start: string, end: string) {
  const title = titleFormat.format(day);
  await page.getByLabel(`Início em ${title}`, { exact: true }).fill(start);
  await page.getByLabel(`Término em ${title}`, { exact: true }).fill(end);
}

async function chooseRoom(page: Page, coordinationId: string, resourceId: string) {
  await page.goto("/bookings");
  await page.getByRole("combobox", { name: "Coordenação" }).selectOption(coordinationId);
  await page.getByRole("combobox", { name: "Sala" }).selectOption(resourceId);
}

test("solicitante envia a reserva e acompanha a aprovação do gestor responsável", async ({ page, context }) => {
  const { requester, manager, otherManager, coordination, resource } = await createBookingFixture();
  const day = localDay(2);

  await page.goto("/bookings");
  await expect(page).toHaveURL(/\/login(?:\?|$)/);

  await signInAs(context, requester.id);
  await chooseRoom(page, coordination.id, resource.id);
  await pickDay(page, day);
  await fillTimes(page, day, "10:00", "11:00");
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

test("pedido atravessando a meia-noite tem 2 dias e o gestor aprova o pedido inteiro", async ({ page, context }) => {
  const { requester, manager, coordination, resource } = await createBookingFixture();
  const first = localDay(3);
  const second = localDay(4);

  await signInAs(context, requester.id);
  await chooseRoom(page, coordination.id, resource.id);
  await pickDay(page, first);
  await pickDay(page, second);
  await fillTimes(page, first, "22:00", "24:00");
  await fillTimes(page, second, "00:00", "01:00");
  await page.getByRole("button", { name: "Enviar solicitação" }).click();
  await expect(page.getByText("Solicitação enviada com sucesso")).toBeVisible();

  const history = page.getByRole("region", { name: "Minhas solicitações" });
  await expect(history.getByText("22:00–24:00")).toBeVisible();
  await expect(history.getByText("00:00–01:00")).toBeVisible();
  const slots = await prisma.bookingSlot.findMany({ where: { booking: { userId: requester.id } }, orderBy: { startsAt: "asc" } });
  expect(slots.map((slot) => [slot.startsAt.toISOString(), slot.endsAt.toISOString()])).toEqual([
    [new Date(first.getTime() + 25 * 60 * 60 * 1000).toISOString(), new Date(first.getTime() + 27 * 60 * 60 * 1000).toISOString()],
    [new Date(second.getTime() + 3 * 60 * 60 * 1000).toISOString(), new Date(second.getTime() + 4 * 60 * 60 * 1000).toISOString()],
  ]);

  await signInAs(context, manager.id);
  await page.goto("/review");
  await expect(page.getByText("22:00–24:00")).toBeVisible();
  await expect(page.getByText("00:00–01:00")).toBeVisible();
  await page.getByRole("button", { name: `Aprovar solicitação de ${resource.name}` }).click();
  await expect(page.getByText("Solicitação aprovada")).toBeVisible();

  const stored = await prisma.bookingSlot.findMany({ where: { booking: { userId: requester.id } } });
  expect(stored.map((slot) => slot.status)).toEqual(["APPROVED", "APPROVED"]);

  // The booking events reached the backend's metrics (internal endpoint, read straight from the API port).
  const metrics = await (await fetch(`http://127.0.0.1:${loadE2eEnv().apiPort}/metrics`)).text();
  expect(metrics).toMatch(/^gira_bookings_total\{action="requested"\} [1-9]/m);
  expect(metrics).toMatch(/^gira_bookings_total\{action="approved"\} [1-9]/m);
  expect(metrics).not.toMatch(/ufpe\.br|[0-9a-f]{8}-[0-9a-f]{4}/);
});
