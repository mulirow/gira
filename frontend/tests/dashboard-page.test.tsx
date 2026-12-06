import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DashboardPage } from "@/pages/dashboard-page";
import { mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const NOW = new Date("2030-06-10T15:00:00.000Z");
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mockMe();
});
afterEach(() => vi.useRealTimers());

function booking(id: string, startsAt: string, overrides: Record<string, unknown> = {}) {
  const end = new Date(Date.parse(startsAt) + 3_600_000).toISOString();
  return {
    id,
    resourceId: "r1",
    startsAt,
    endsAt: end,
    days: [{ startsAt, endsAt: end }],
    status: "PENDING",
    rejectionReason: null,
    createdAt: "2030-06-01T00:00:00.000Z",
    resource: { id: "r1", name: `Sala ${id}`, coordinationName: "Coord A" },
    ...overrides,
  };
}

const mockMine = (list: unknown[]) => server.use(http.get("/api/bookings/mine", () => HttpResponse.json(list)));
const routes = [{ path: "/dashboard", element: <DashboardPage /> }, { path: "/bookings", element: <p>tela de reservas</p> }];
const section = (name: string) => screen.findByRole("region", { name });

test("separa próximas e anteriores; começar exatamente agora conta como anterior", async () => {
  mockMine([
    booking("futura", "2030-06-10T15:01:00.000Z"),
    booking("agora", NOW.toISOString(), { status: "APPROVED" }),
    booking("passada", "2030-06-09T10:00:00.000Z", { status: "APPROVED" }),
  ]);
  renderRoutes(routes, "/dashboard");

  const upcoming = await section("Próximas");
  expect(within(upcoming).getByRole("heading", { name: "Sala futura" })).toBeInTheDocument();
  expect(within(upcoming).queryByRole("heading", { name: "Sala agora" })).not.toBeInTheDocument();
  const past = screen.getByRole("region", { name: "Anteriores" });
  expect(within(past).getByRole("heading", { name: "Sala agora" })).toBeInTheDocument();
  expect(within(past).getByRole("heading", { name: "Sala passada" })).toBeInTheDocument();
  expect(within(past).queryByRole("button", { name: /Cancelar/ })).not.toBeInTheDocument();
});

test("cancelar só em futuras PENDING/APPROVED", async () => {
  mockMine([
    booking("pendente", "2030-06-11T10:00:00.000Z"),
    booking("aprovada", "2030-06-12T10:00:00.000Z", { status: "APPROVED" }),
    booking("recusada", "2030-06-13T10:00:00.000Z", { status: "REJECTED", rejectionReason: "Sem vaga" }),
    booking("cancelada", "2030-06-14T10:00:00.000Z", { status: "CANCELED" }),
  ]);
  renderRoutes(routes, "/dashboard");
  await section("Próximas");
  expect(await screen.findByRole("button", { name: "Cancelar solicitação de Sala pendente" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cancelar solicitação de Sala aprovada" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /de Sala recusada/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /de Sala cancelada/ })).not.toBeInTheDocument();
  expect(screen.getByText("Motivo: Sem vaga")).toBeInTheDocument();
});

test("cancelar pede confirmação e faz exatamente 1 chamada, sem body", async () => {
  mockMine([booking("b1", "2030-06-11T10:00:00.000Z")]);
  const calls: { path: string; body: string }[] = [];
  server.use(http.post("/api/bookings/:id/cancel", async ({ request }) => {
    calls.push({ path: new URL(request.url).pathname, body: await request.text() });
    return HttpResponse.json({});
  }));
  renderRoutes(routes, "/dashboard");

  await userEvent.click(await screen.findByRole("button", { name: "Cancelar solicitação de Sala b1" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
  expect(calls).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: "Cancelar solicitação de Sala b1" }));
  await userEvent.dblClick(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar cancelamento" }));
  expect(await screen.findByText("Solicitação cancelada")).toBeInTheDocument();
  expect(calls).toEqual([{ path: "/api/bookings/b1/cancel", body: "" }]);
});

test("409 mostra a mensagem do backend", async () => {
  mockMine([booking("b1", "2030-06-11T10:00:00.000Z")]);
  server.use(http.post("/api/bookings/:id/cancel", () => HttpResponse.json({ code: "BOOKING_NOT_CANCELABLE", message: "Não pode mais cancelar." }, { status: 409 })));
  renderRoutes(routes, "/dashboard");
  await userEvent.click(await screen.findByRole("button", { name: "Cancelar solicitação de Sala b1" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar cancelamento" }));
  expect(await screen.findByText("Não pode mais cancelar.")).toBeInTheDocument();
});

test("vazios: sem solicitações e seções vazias", async () => {
  mockMine([]);
  const first = renderRoutes(routes, "/dashboard");
  expect(await screen.findByText("Você ainda não enviou solicitações de reserva.")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("link", { name: "Solicitar reserva" }));
  expect(await screen.findByText("tela de reservas")).toBeInTheDocument();
  first.unmount();

  mockMine([booking("so-passada", "2030-06-01T10:00:00.000Z", { status: "APPROVED" })]);
  renderRoutes(routes, "/dashboard");
  expect(await screen.findByText("Nenhuma solicitação futura.")).toBeInTheDocument();
});

test("erro 5xx mostra o alerta com tentar novamente", async () => {
  server.use(http.get("/api/bookings/mine", () => HttpResponse.json({ code: "INTERNAL", message: "x" }, { status: 500 })));
  renderRoutes(routes, "/dashboard");
  expect(await screen.findByText("Não foi possível carregar suas solicitações.", {}, { timeout: 4000 })).toBeInTheDocument();
});
