import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { BookingsPage } from "@/pages/bookings-page";
import { renderRoutes } from "./helpers";
import { server } from "./server";

const catalog = {
  coordinations: [{ id: "c1", name: "Coord A" }],
  resources: [{ id: "r1", coordinationId: "c1", coordinationName: "Coord A", name: "Sala 1", description: "d", operationalStatus: "AVAILABLE" }],
};

function booking(index: number, overrides: Record<string, unknown> = {}) {
  const start = new Date(Date.UTC(2031, 0, 1 + index, 13, 0));
  return {
    id: `b${index}`,
    resourceId: "r1",
    startsAt: start.toISOString(),
    endsAt: new Date(start.getTime() + 3_600_000).toISOString(),
    days: [{ startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 3_600_000).toISOString() }],
    status: "PENDING",
    rejectionReason: null,
    createdAt: "2030-01-01T00:00:00.000Z",
    resource: { id: "r1", name: `Sala ${index}`, coordinationName: "Coord A" },
    ...overrides,
  };
}

function mockApi(mine: unknown[], resourcesBody: object = catalog) {
  const availability: string[] = [];
  server.use(
    http.get("/api/resources", () => HttpResponse.json(resourcesBody)),
    http.get("/api/bookings/mine", () => HttpResponse.json(mine)),
    http.get("/api/resources/:id/bookings", ({ request }) => {
      availability.push(request.url);
      return HttpResponse.json([]);
    }),
  );
  return availability;
}

const routes = [{ path: "/bookings", element: <BookingsPage /> }];

test("histórico limitado a 20, do mais recente para o mais antigo", async () => {
  mockApi(Array.from({ length: 25 }, (_, index) => booking(index)));
  renderRoutes(routes, "/bookings");

  const list = await screen.findByRole("region", { name: "Minhas solicitações" });
  const items = await within(list).findAllByRole("listitem");
  expect(items).toHaveLength(20);
  expect(within(items[0]!).getByRole("heading", { name: "Sala 24" })).toBeInTheDocument();
  expect(within(items[19]!).getByRole("heading", { name: "Sala 5" })).toBeInTheDocument();
  expect(within(list).getByText("Últimas 20")).toBeInTheDocument();
});

test("mostra status, período local e motivo da recusa como texto puro", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  mockApi([
    booking(1, { status: "REJECTED", rejectionReason: evil, resource: { id: "r1", name: evil, coordinationName: "Coord A" } }),
    booking(2, { status: "APPROVED" }),
  ]);
  const { container } = renderRoutes(routes, "/bookings");

  expect(await screen.findByText(`Motivo: ${evil}`)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: evil })).toBeInTheDocument();
  expect(screen.getByText("Recusada")).toBeInTheDocument();
  expect(screen.getByText("Aprovada")).toBeInTheDocument();
  expect(screen.getByText("03/01/2031, 10:00 – 11:00")).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
});

test("sem solicitações mostra o vazio do histórico", async () => {
  mockApi([]);
  renderRoutes(routes, "/bookings");
  expect(await screen.findByText("Você ainda não enviou solicitações.")).toBeInTheDocument();
});

test("catálogo vazio mostra 'Nenhuma sala cadastrada'", async () => {
  mockApi([], { coordinations: [], resources: [] });
  renderRoutes(routes, "/bookings");
  expect(await screen.findByText("Nenhuma sala cadastrada")).toBeInTheDocument();
});

test("?resourceId= válido pré-seleciona; '..' e desconhecido não chamam a agenda", async () => {
  const availability = mockApi([]);
  const first = renderRoutes(routes, "/bookings?resourceId=r1");
  expect(await screen.findByRole("combobox", { name: "Sala" })).toHaveValue("r1");
  expect(await screen.findByRole("heading", { name: "Período e reservas existentes" })).toBeInTheDocument();
  expect(availability).toHaveLength(1);
  first.unmount();

  availability.length = 0;
  for (const id of ["..", "nao-existe"]) {
    const view = renderRoutes(routes, `/bookings?resourceId=${id}`);
    expect(await screen.findByRole("combobox", { name: "Coordenação" })).toHaveValue("");
    view.unmount();
  }
  expect(availability).toEqual([]);
});

test("pedido com vários dias mostra o período e uma linha por dia, com 24:00 no fim do trecho", async () => {
  mockApi([
    booking(1, {
      startsAt: "2031-12-09T01:00:00.000Z",
      endsAt: "2031-12-09T04:00:00.000Z",
      days: [
        { startsAt: "2031-12-09T01:00:00.000Z", endsAt: "2031-12-09T03:00:00.000Z" },
        { startsAt: "2031-12-09T03:00:00.000Z", endsAt: "2031-12-09T04:00:00.000Z" },
      ],
    }),
  ]);
  renderRoutes(routes, "/bookings");
  const list = await screen.findByRole("region", { name: "Minhas solicitações" });
  const card = (await within(list).findAllByRole("listitem"))[0]!;
  expect(within(card).getByText("8 a 9 de dez.")).toBeInTheDocument();
  expect(within(card).getByText("seg., 8/12 22:00–24:00")).toBeInTheDocument();
  expect(within(card).getByText("ter., 9/12 00:00–01:00")).toBeInTheDocument();
});
