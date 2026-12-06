import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { BookingRequestForm } from "@/features/bookings/booking-request-form";
import { renderRoutes } from "./helpers";
import { server } from "./server";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2030, 0, 31, 23, 59, 58));
});
afterEach(() => vi.useRealTimers());

const coordinations = [
  { id: "design", name: "Design" },
  { id: "artes", name: "Artes" },
];
const resource = (id: string, coordinationId: string, name: string, operationalStatus: string) => ({
  id,
  coordinationId,
  coordinationName: coordinations.find((c) => c.id === coordinationId)?.name,
  name,
  description: "d",
  operationalStatus,
});
const resources = [
  resource("sala-1", "design", "Sala 1", "AVAILABLE"),
  resource("sala-2", "design", "Sala 2", "IN_MAINTENANCE"),
  resource("sala-3", "design", "Sala 3", "BROKEN"),
  resource("sala-4", "artes", "Sala 4", "AVAILABLE"),
];

function mockApi() {
  const availability: string[] = [];
  const posts: unknown[] = [];
  server.use(
    http.get("/api/resources", () => HttpResponse.json({ coordinations, resources })),
    http.get("/api/resources/:id/bookings", ({ request }) => {
      availability.push(new URL(request.url).pathname + new URL(request.url).search);
      return HttpResponse.json([]);
    }),
    http.post("/api/bookings", async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json({}, { status: 201 });
    }),
  );
  return { availability, posts };
}

const routes = (resourceId?: string) => [{ path: "/", element: <BookingRequestForm initialResourceId={resourceId} /> }];
const field = (name: RegExp | string) => screen.findByLabelText(name);

test("filtra salas por coordenação e só libera calendário e envio de sala disponível", async () => {
  const { availability } = mockApi();
  renderRoutes(routes(), "/");

  const coordination = await screen.findByRole("combobox", { name: "Coordenação" });
  const room = screen.getByRole<HTMLSelectElement>("combobox", { name: "Sala" });
  const submit = screen.getByRole("button", { name: "Enviar solicitação" });
  expect(room).toBeDisabled();
  expect(submit).toBeDisabled();
  expect(screen.queryByRole("heading", { name: "Reservas existentes" })).not.toBeInTheDocument();

  await userEvent.selectOptions(coordination, "design");
  expect(room).toBeEnabled();
  expect(within(room).getByRole("option", { name: "Sala 1" })).toBeEnabled();
  expect(within(room).getByRole("option", { name: "Sala 2 — Em manutenção" })).toBeDisabled();
  expect(within(room).getByRole("option", { name: "Sala 3 — Quebrada" })).toBeDisabled();
  expect(within(room).queryByRole("option", { name: "Sala 4" })).not.toBeInTheDocument();

  await userEvent.selectOptions(room, "sala-1");
  expect(submit).toBeEnabled();
  expect(screen.getByRole("heading", { name: "Reservas existentes" })).toBeInTheDocument();
  expect(await screen.findByText("Nenhuma reserva pendente ou aprovada neste dia.")).toBeInTheDocument();
  expect(availability).toEqual(["/api/resources/sala-1/bookings?month=2030-01"]);

  await userEvent.selectOptions(coordination, "artes");
  expect(room).toHaveValue("");
  expect(submit).toBeDisabled();
  expect(screen.queryByRole("heading", { name: "Reservas existentes" })).not.toBeInTheDocument();
  expect(within(room).getByRole("option", { name: "Sala 4" })).toBeInTheDocument();
});

test("limites de início e término, reajuste do término e envio em UTC com corpo mínimo", async () => {
  const { posts } = mockApi();
  renderRoutes(routes(), "/");
  const start = (await field("Início")) as HTMLInputElement;
  const end = (await field("Término")) as HTMLInputElement;
  expect(start.min).toBe("2030-02-01T00:00");
  expect(end.min).toBe("2030-02-01T00:00");

  fireEvent.change(start, { target: { value: "2030-02-01T22:00" } });
  expect(end.min).toBe("2030-02-01T22:01");
  fireEvent.change(start, { target: { value: "" } });
  expect(end.min).toBe(start.min);

  fireEvent.change(start, { target: { value: "2030-02-01T23:59" } });
  expect(end.min).toBe("2030-02-02T00:00");
  fireEvent.change(end, { target: { value: "2030-02-02T00:30" } });
  fireEvent.change(start, { target: { value: "2030-02-02T01:00" } });
  expect(end).toHaveValue("2030-02-02T01:01");
  fireEvent.change(start, { target: { value: "2030-02-01T23:59" } });
  fireEvent.change(end, { target: { value: "2030-02-02T00:30" } });

  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Coordenação" }), "artes");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sala" }), "sala-4");
  await screen.findByText("Nenhuma reserva pendente ou aprovada neste dia.");
  await userEvent.click(screen.getByRole("button", { name: "Enviar solicitação" }));

  expect(await screen.findByText("Solicitação enviada com sucesso")).toBeInTheDocument();
  expect(posts).toEqual([
    { resourceId: "sala-4", days: [{ startsAt: "2030-02-02T02:59:00.000Z", endsAt: "2030-02-02T03:30:00.000Z" }] },
  ]);
  expect(Object.keys(posts[0] as object).sort()).toEqual(["days", "resourceId"]);
  expect(start).toHaveValue("");
  expect(end).toHaveValue("");
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-4");
});

test("campos vazios e término antes do início não enviam", async () => {
  const { posts } = mockApi();
  renderRoutes(routes("sala-1"), "/");
  const start = await field("Início");
  await userEvent.click(screen.getByRole("button", { name: "Enviar solicitação" }));
  await waitFor(() => expect(start).toBeInvalid());
  expect(start).toHaveAccessibleDescription("Informe o início.");
  expect(await field("Término")).toHaveAccessibleDescription("Informe o término.");

  fireEvent.change(start, { target: { value: "2030-02-02T10:00" } });
  fireEvent.change(await field("Término"), { target: { value: "2030-02-02T10:00" } });
  await userEvent.click(screen.getByRole("button", { name: "Enviar solicitação" }));
  expect(await field("Término")).toHaveAccessibleDescription(/O término deve ser posterior/);
  expect(posts).toEqual([]);
});

test("pré-seleciona a sala do ?resourceId= quando está no catálogo e disponível", async () => {
  const { availability } = mockApi();
  renderRoutes(routes("sala-4"), "/");
  expect(await screen.findByRole("combobox", { name: "Coordenação" })).toHaveValue("artes");
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-4");
  expect(await screen.findByRole("heading", { name: "Reservas existentes" })).toBeInTheDocument();
  expect(availability).toEqual(["/api/resources/sala-4/bookings?month=2030-01"]);
});

test.each([["desconhecida", "sala-99"], ["indisponível", "sala-2"], ["com ..", ".."], ["com barra", "../x"], ["vazia", ""]])(
  "?resourceId= %s é ignorado sem chamar a agenda",
  async (_name, id) => {
    const { availability } = mockApi();
    renderRoutes(routes(id), "/");
    expect(await screen.findByRole("combobox", { name: "Coordenação" })).toHaveValue("");
    expect(screen.queryByRole("heading", { name: "Reservas existentes" })).not.toBeInTheDocument();
    expect(availability).toEqual([]);
  },
);

test.each([
  ["BOOKING_CONFLICT", 409, "Já existe reserva nesse horário."],
  ["RESOURCE_UNAVAILABLE", 409, "Sala indisponível para reservas."],
  ["BOOKING_INVALID_PERIOD", 400, "Período inválido."],
])("%s mostra a mensagem do backend e mantém os valores", async (code, status, message) => {
  mockApi();
  server.use(http.post("/api/bookings", () => HttpResponse.json({ code, message }, { status })));
  renderRoutes(routes("sala-1"), "/");
  const start = (await field("Início")) as HTMLInputElement;
  fireEvent.change(start, { target: { value: "2030-02-02T10:00" } });
  fireEvent.change(await field("Término"), { target: { value: "2030-02-02T11:00" } });
  await userEvent.click(screen.getByRole("button", { name: "Enviar solicitação" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(start).toHaveValue("2030-02-02T10:00");
  expect(await field("Término")).toHaveValue("2030-02-02T11:00");
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-1");
  expect(screen.getByRole("button", { name: "Enviar solicitação" })).toBeEnabled();
});

test("botão desabilitado durante o envio: duplo clique gera 1 chamada", async () => {
  const gate = Promise.withResolvers<void>();
  let calls = 0;
  mockApi();
  server.use(
    http.post("/api/bookings", async () => {
      calls += 1;
      await gate.promise;
      return HttpResponse.json({}, { status: 201 });
    }),
  );
  renderRoutes(routes("sala-1"), "/");
  fireEvent.change(await field("Início"), { target: { value: "2030-02-02T10:00" } });
  fireEvent.change(await field("Término"), { target: { value: "2030-02-02T11:00" } });

  const submit = screen.getByRole("button", { name: "Enviar solicitação" });
  await userEvent.dblClick(submit);
  expect(await screen.findByRole("button", { name: "Enviando..." })).toBeDisabled();
  gate.resolve();
  await screen.findByText("Solicitação enviada com sucesso");
  expect(calls).toBe(1);
});

test("catálogo vazio mostra o aviso", async () => {
  server.use(http.get("/api/resources", () => HttpResponse.json({ coordinations: [], resources: [] })));
  renderRoutes(routes(), "/");
  expect(await screen.findByText("Nenhuma sala cadastrada")).toBeInTheDocument();
});
