import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse, type JsonBodyType } from "msw";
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
  expect(screen.queryByRole("heading", { name: "Período e reservas existentes" })).not.toBeInTheDocument();

  await userEvent.selectOptions(coordination, "design");
  expect(room).toBeEnabled();
  expect(within(room).getByRole("option", { name: "Sala 1" })).toBeEnabled();
  expect(within(room).getByRole("option", { name: "Sala 2 — Em manutenção" })).toBeDisabled();
  expect(within(room).getByRole("option", { name: "Sala 3 — Quebrada" })).toBeDisabled();
  expect(within(room).queryByRole("option", { name: "Sala 4" })).not.toBeInTheDocument();

  await userEvent.selectOptions(room, "sala-1");
  expect(submit).toBeEnabled();
  expect(screen.getByRole("heading", { name: "Período e reservas existentes" })).toBeInTheDocument();
  expect(await screen.findByText("Nenhuma reserva pendente ou aprovada neste dia.")).toBeInTheDocument();
  expect(availability).toEqual(["/api/resources/sala-1/bookings?month=2030-01"]);

  await userEvent.selectOptions(coordination, "artes");
  expect(room).toHaveValue("");
  expect(submit).toBeDisabled();
  expect(screen.queryByRole("heading", { name: "Período e reservas existentes" })).not.toBeInTheDocument();
  expect(within(room).getByRole("option", { name: "Sala 4" })).toBeInTheDocument();
});

const submit = () => screen.getByRole("button", { name: "Enviar solicitação" });
const dayButton = (name: RegExp) => screen.getByRole("button", { name });
const FRI = /^sexta-feira, 1 de fevereiro/;
const SAT = /^sábado, 2 de fevereiro/;

// Navigates to February 2030 and picks the period (first and last day).
async function pickPeriod(first = FRI, last = SAT) {
  await userEvent.click(await screen.findByRole("button", { name: "Próximo mês" }));
  await userEvent.click(dayButton(first));
  await userEvent.click(dayButton(last));
}

async function typeTimes(title: string, start: string, end: string) {
  await userEvent.type(await field(`Início em ${title}`), start);
  await userEvent.type(await field(`Término em ${title}`), end);
}

test("um bloco de horários por dia, com rótulos únicos e máscara HH:mm", async () => {
  mockApi();
  renderRoutes(routes("sala-4"), "/");
  await pickPeriod();

  expect(await field("Início em sex., 1 de fev.")).toBeInTheDocument();
  expect(await field("Término em sáb., 2 de fev.")).toBeInTheDocument();
  expect(screen.getAllByRole("group", { name: /de fev\./ })).toHaveLength(2);
  const start = (await field("Início em sex., 1 de fev.")) as HTMLInputElement;
  expect(start).toHaveAttribute("inputmode", "numeric");
  expect(start).toHaveAttribute("placeholder", "HH:mm");
  expect(start).toHaveAttribute("maxlength", "5");
  expect(start).toHaveAttribute("autocomplete", "off");
  expect(document.querySelector("input[type=datetime-local]")).toBeNull();

  await userEvent.type(start, "14x3009");
  expect(start).toHaveValue("14:30");
  const end = await field("Término em sex., 1 de fev.");
  await userEvent.type(end, "9");
  await userEvent.tab();
  expect(end).toHaveValue("09:00");
  await userEvent.clear(end);
  await userEvent.type(end, "09");
  await userEvent.tab();
  expect(end).toHaveValue("09:00");
});

test("envia 2 dias atravessando a meia-noite com 24:00 virando 00:00 do dia seguinte", async () => {
  const { posts } = mockApi();
  renderRoutes(routes("sala-4"), "/");
  await pickPeriod();
  await typeTimes("sex., 1 de fev.", "2200", "2400");
  await typeTimes("sáb., 2 de fev.", "0000", "0100");
  await userEvent.click(submit());

  expect(await screen.findByText("Solicitação enviada com sucesso")).toBeInTheDocument();
  expect(posts).toEqual([
    {
      resourceId: "sala-4",
      days: [
        { startsAt: "2030-02-02T01:00:00.000Z", endsAt: "2030-02-02T03:00:00.000Z" },
        { startsAt: "2030-02-02T03:00:00.000Z", endsAt: "2030-02-02T04:00:00.000Z" },
      ],
    },
  ]);
  expect(Object.keys(posts[0] as object).sort()).toEqual(["days", "resourceId"]);
  expect(screen.queryByRole("group", { name: /de fev\./ })).not.toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-4");
});

test("período de 1 dia envia 1 item; o fuso do navegador não muda o horário de Recife", async () => {
  const previousTz = process.env.TZ;
  process.env.TZ = "America/Manaus";
  try {
    const { posts } = mockApi();
    renderRoutes(routes("sala-4"), "/");
    await pickPeriod(FRI, FRI);
    await typeTimes("sex., 1 de fev.", "1000", "1130");
    await userEvent.click(submit());
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts).toEqual([{ resourceId: "sala-4", days: [{ startsAt: "2030-02-01T13:00:00.000Z", endsAt: "2030-02-01T14:30:00.000Z" }] }]);
  } finally {
    process.env.TZ = previousTz;
  }
});

test("sem período, campos vazios e horários inválidos não enviam", async () => {
  const { posts } = mockApi();
  renderRoutes(routes("sala-1"), "/");
  await userEvent.click(await screen.findByRole("button", { name: "Próximo mês" }));
  await userEvent.click(submit());
  expect(await screen.findByText("Escolha o período no calendário.")).toBeInTheDocument();

  await userEvent.click(dayButton(FRI));
  await userEvent.click(dayButton(FRI));
  await userEvent.click(submit());
  const start = await field("Início em sex., 1 de fev.");
  await waitFor(() => expect(start).toBeInvalid());
  expect(start).toHaveAccessibleDescription("Informe o início.");
  expect(await field("Término em sex., 1 de fev.")).toHaveAccessibleDescription("Informe o término.");

  await typeTimes("sex., 1 de fev.", "1000", "1000");
  await userEvent.click(submit());
  expect(await field("Término em sex., 1 de fev.")).toHaveAccessibleDescription("O término deve ser depois do início.");

  await userEvent.clear(await field("Término em sex., 1 de fev."));
  await userEvent.type(await field("Término em sex., 1 de fev."), "0000");
  await userEvent.click(submit());
  expect(await field("Término em sex., 1 de fev.")).toHaveAccessibleDescription("Use o formato HH:mm.");
  expect(posts).toEqual([]);
});

test("no dia de hoje o início precisa estar no futuro", async () => {
  vi.setSystemTime(new Date(2030, 1, 1, 12, 0, 0));
  const { posts } = mockApi();
  renderRoutes(routes("sala-1"), "/");
  await userEvent.click(await screen.findByRole("button", { name: /^sexta-feira, 1 de fevereiro/ }));
  await userEvent.click(dayButton(FRI));
  await typeTimes("sex., 1 de fev.", "1100", "1300");
  await userEvent.click(submit());
  expect(await field("Início em sex., 1 de fev.")).toHaveAccessibleDescription("O início deve ser no futuro.");
  expect(posts).toEqual([]);
});

test("um clique já mostra o bloco do dia e envia 1 dia", async () => {
  const { posts } = mockApi();
  renderRoutes(routes("sala-4"), "/");
  await userEvent.click(await screen.findByRole("button", { name: "Próximo mês" }));
  await userEvent.click(dayButton(FRI));
  expect(await field("Início em sex., 1 de fev.")).toBeInTheDocument();
  expect(screen.getAllByRole("group", { name: /de fev\./ })).toHaveLength(1);
  await typeTimes("sex., 1 de fev.", "1000", "1100");
  await userEvent.click(submit());
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts).toEqual([{ resourceId: "sala-4", days: [{ startsAt: "2030-02-01T13:00:00.000Z", endsAt: "2030-02-01T14:00:00.000Z" }] }]);
});

test("estender o período mantém os horários do 1º dia; vários dias + clique recomeça com 1 dia", async () => {
  mockApi();
  renderRoutes(routes("sala-4"), "/");
  await userEvent.click(await screen.findByRole("button", { name: "Próximo mês" }));
  await userEvent.click(dayButton(FRI));
  await typeTimes("sex., 1 de fev.", "1000", "1100");
  await userEvent.click(dayButton(FRI));
  expect(screen.getAllByRole("group", { name: /de fev\./ })).toHaveLength(1);
  await userEvent.click(dayButton(SAT));
  expect(screen.getAllByRole("group", { name: /de fev\./ })).toHaveLength(2);
  expect(await field("Início em sex., 1 de fev.")).toHaveValue("10:00");
  expect(await field("Término em sáb., 2 de fev.")).toHaveValue("");

  await userEvent.click(dayButton(/^domingo, 3 de fevereiro/));
  expect(screen.getAllByRole("group", { name: /de fev\./ })).toHaveLength(1);
  expect(await field("Início em dom., 3 de fev.")).toHaveValue("");
});

test("trocar de sala mantém datas e horários", async () => {
  mockApi();
  renderRoutes(routes("sala-4"), "/");
  await pickPeriod(FRI, FRI);
  await typeTimes("sex., 1 de fev.", "1000", "1100");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Coordenação" }), "design");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sala" }), "sala-1");
  expect(await field("Início em sex., 1 de fev.")).toHaveValue("10:00");
  expect(dayButton(/^sexta-feira, 1 de fevereiro/)).toHaveAccessibleName(/início e fim do período \(1 dia\)/);
});

test("pré-seleciona a sala do ?resourceId= quando está no catálogo e disponível", async () => {
  const { availability } = mockApi();
  renderRoutes(routes("sala-4"), "/");
  expect(await screen.findByRole("combobox", { name: "Coordenação" })).toHaveValue("artes");
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-4");
  expect(await screen.findByRole("heading", { name: "Período e reservas existentes" })).toBeInTheDocument();
  expect(availability).toEqual(["/api/resources/sala-4/bookings?month=2030-01"]);
});

test.each([["desconhecida", "sala-99"], ["indisponível", "sala-2"], ["com ..", ".."], ["com barra", "../x"], ["vazia", ""]])(
  "?resourceId= %s é ignorado sem chamar a agenda",
  async (_name, id) => {
    const { availability } = mockApi();
    renderRoutes(routes(id), "/");
    expect(await screen.findByRole("combobox", { name: "Coordenação" })).toHaveValue("");
    expect(screen.queryByRole("heading", { name: "Período e reservas existentes" })).not.toBeInTheDocument();
    expect(availability).toEqual([]);
  },
);

function failWith(status: number, body: JsonBodyType) {
  server.use(http.post("/api/bookings", () => HttpResponse.json(body, { status })));
}

async function fillTwoDays() {
  await pickPeriod();
  await typeTimes("sex., 1 de fev.", "1000", "1100");
  await typeTimes("sáb., 2 de fev.", "1000", "1100");
  await userEvent.click(submit());
}

test.each([
  ["RESOURCE_UNAVAILABLE", 409, "Sala indisponível para reservas."],
  ["BOOKING_INVALID_PERIOD", 400, "Período inválido."],
])("%s sem detalhes mostra a mensagem do backend no topo e mantém os valores", async (code, status, message) => {
  mockApi();
  failWith(status, { code, message });
  renderRoutes(routes("sala-1"), "/");
  await fillTwoDays();

  expect(await screen.findByRole("alert")).toHaveTextContent(message);
  expect(await field("Início em sex., 1 de fev.")).toHaveValue("10:00");
  expect(screen.getByRole("combobox", { name: "Sala" })).toHaveValue("sala-1");
  expect(submit()).toBeEnabled();
});

test("409 com details.day aparece no bloco do dia certo", async () => {
  mockApi();
  failWith(409, { code: "BOOKING_CONFLICT", message: "Conflito.", details: { day: "2030-02-02" } });
  renderRoutes(routes("sala-1"), "/");
  await fillTwoDays();

  const block = await screen.findByRole("group", { name: "sáb., 2 de fev." });
  expect(await within(block).findByRole("alert")).toHaveTextContent("Já existe uma reserva neste horário em sáb., 2 de fev.");
  expect(within(screen.getByRole("group", { name: "sex., 1 de fev." })).queryByRole("alert")).not.toBeInTheDocument();
  expect(screen.queryByText("Conflito.")).not.toBeInTheDocument();
});

test("400 com details.dayIndex aparece no bloco correspondente", async () => {
  mockApi();
  failWith(400, { code: "BOOKING_INVALID_PERIOD", message: "Dia inválido.", details: { dayIndex: 0 } });
  renderRoutes(routes("sala-1"), "/");
  await fillTwoDays();
  const block = await screen.findByRole("group", { name: "sex., 1 de fev." });
  expect(await within(block).findByRole("alert")).toHaveTextContent("Dia inválido.");
});

test.each([
  ["índice fora do período", { dayIndex: 30 }],
  ["índice 99", { dayIndex: 99 }],
  ["dia fora do período", { day: "2030-03-01" }],
  ["detalhes de validação", [{ path: "days", message: "x" }]],
  ["chave extra", { day: "2030-02-01", extra: "<b>x</b>" }],
  ["dia malformado", { day: "<img src=x>" }],
])("details malformado (%s) cai no alerta do topo sem quebrar", async (_name, details) => {
  mockApi();
  failWith(409, { code: "BOOKING_CONFLICT", message: "Conflito.", details });
  renderRoutes(routes("sala-1"), "/");
  await fillTwoDays();
  expect(await screen.findByRole("alert")).toHaveTextContent("Conflito.");
  expect(screen.getAllByRole("alert")).toHaveLength(1);
  expect(document.body.innerHTML).not.toContain("<img src=x>");
});

test("trocar de sala, mudar o período ou limpar apaga o erro do dia", async () => {
  mockApi();
  failWith(409, { code: "BOOKING_CONFLICT", message: "Conflito.", details: { day: "2030-02-02" } });
  renderRoutes(routes("sala-1"), "/");
  await fillTwoDays();
  await screen.findByText(/Já existe uma reserva neste horário/);

  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sala" }), "sala-1");
  expect(screen.queryByText(/Já existe uma reserva/)).not.toBeInTheDocument();

  await userEvent.click(submit());
  await screen.findByText(/Já existe uma reserva neste horário/);
  await userEvent.click(screen.getByRole("button", { name: "Limpar datas" }));
  expect(screen.queryByText(/Já existe uma reserva/)).not.toBeInTheDocument();
});

test("botão desabilitado durante o envio: duplo clique e Enter no campo geram 1 chamada", async () => {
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
  await pickPeriod(FRI, FRI);
  await typeTimes("sex., 1 de fev.", "1000", "1100");

  await userEvent.dblClick(submit());
  expect(await screen.findByRole("button", { name: "Enviando..." })).toBeDisabled();
  await userEvent.type(await field("Término em sex., 1 de fev."), "{Enter}");
  gate.resolve();
  await waitFor(() => expect(submit()).toBeEnabled());
  expect(calls).toBe(1);
});

test("catálogo vazio mostra o aviso", async () => {
  server.use(http.get("/api/resources", () => HttpResponse.json({ coordinations: [], resources: [] })));
  renderRoutes(routes(), "/");
  expect(await screen.findByText("Nenhuma sala cadastrada")).toBeInTheDocument();
});
