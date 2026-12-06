import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AvailabilityCalendar } from "@/features/bookings/availability-calendar";
import { EMPTY_RANGE, type DayRange } from "@/features/bookings/date-range";
import { renderRoutes } from "./helpers";
import { server } from "./server";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2030, 0, 31, 12));
});
afterEach(() => vi.useRealTimers());

const emptyDay = "Nenhuma reserva pendente ou aprovada neste dia.";
const requestFailure = "Não foi possível carregar as reservas desta sala.";

function Room() {
  const [params] = useSearchParams();
  const [range, setRange] = useState<DayRange>(EMPTY_RANGE);
  return (
    <>
      <AvailabilityCalendar resourceId={params.get("room") ?? "sala-1"} range={range} onRangeChange={setRange} />
      <p data-testid="period">{`${range.start ?? "-"}|${range.end ?? "-"}`}</p>
    </>
  );
}
const period = () => screen.getByTestId("period").textContent;
const routes = [{ path: "/", element: <Room /> }];

function booking(startsAt: Date, endsAt: Date, status: "PENDING" | "APPROVED" = "APPROVED") {
  return { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), status };
}

type Handler = (info: { request: Request }) => Response | Promise<Response>;
function mockAvailability(handler: Handler = () => HttpResponse.json([])) {
  const calls: { path: string; month: string | null; signal: AbortSignal }[] = [];
  server.use(
    http.get("/api/resources/:id/bookings", (info) => {
      const url = new URL(info.request.url);
      calls.push({ path: url.pathname, month: url.searchParams.get("month"), signal: info.request.signal });
      return handler(info);
    }),
  );
  return calls;
}

// The day that holds the focus ring (tabindex 0), not necessarily part of the period.
function selectedDay() {
  const grid = screen.getByRole("grid", { name: "Período e reservas existentes" });
  return within(grid).getAllByRole("button").find((button) => button.getAttribute("tabindex") === "0")!;
}
const day = (name: RegExp) => screen.getByRole("button", { name });

test("consulta a sala e o mês e anuncia o carregamento e o dia livre", async () => {
  const gate = Promise.withResolvers<void>();
  const calls = mockAvailability(async () => {
    await gate.promise;
    return HttpResponse.json([]);
  });
  renderRoutes(routes, "/?room=sala-9");

  expect(screen.getByText("Carregando reservas...")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Carregando reservas.");
  expect(selectedDay()).toHaveAttribute("aria-current", "date");
  expect(selectedDay()).toHaveAttribute("tabindex", "0");
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]).toMatchObject({ path: "/api/resources/sala-9/bookings", month: "2030-01" });

  await act(async () => gate.resolve());
  expect(await screen.findByText(emptyDay)).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("0 reservas: 0 pendentes e 0 aprovadas.");
});

test("estados, quantidades, intervalos e virada de mês", async () => {
  const bookings = [
    booking(new Date(2030, 0, 30, 23), new Date(2030, 0, 31, 0)),
    booking(new Date(2030, 0, 31, 8), new Date(2030, 0, 31, 9), "PENDING"),
    booking(new Date(2030, 0, 31, 10), new Date(2030, 0, 31, 11)),
    booking(new Date(2030, 0, 31, 11), new Date(2030, 0, 31, 12)),
    booking(new Date(2030, 0, 31, 23), new Date(2030, 1, 1, 1)),
  ];
  const calls = mockAvailability(() => HttpResponse.json(bookings));
  renderRoutes(routes, "/");

  expect(await screen.findByText("08:00 – 09:00")).toBeInTheDocument();
  expect(screen.getByText(/31\/01.*23:00.*01\/02.*01:00/)).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
  expect(screen.getByRole("status")).toHaveTextContent("4 reservas: 1 pendente e 3 aprovadas.");
  expect(within(selectedDay()).getByText("+1")).toBeInTheDocument();

  selectedDay().focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(screen.queryByText("08:00 – 09:00")).not.toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(selectedDay()).toHaveAccessibleName(/30 de janeiro.*1 reserva/);

  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(await screen.findByText(/31\/01.*23:00.*01\/02.*01:00/)).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(calls.at(-1)?.month).toBe("2030-02");

  await userEvent.click(screen.getByRole("button", { name: "Mês anterior" }));
  await screen.findByText(emptyDay);
  expect(selectedDay()).toHaveAccessibleName(/1 de janeiro.*0 reservas/);
  expect(period()).toBe("-|-");
});

test.each([
  ["404", () => HttpResponse.json({ code: "RESOURCE_NOT_FOUND", message: "x" }, { status: 404 })],
  ["5xx", () => HttpResponse.json({ code: "INTERNAL", message: "x" }, { status: 503 })],
])("mostra o erro de carregamento após %s", async (_name, respond) => {
  mockAvailability(respond);
  renderRoutes(routes, "/");
  expect(await screen.findByText(requestFailure, {}, { timeout: 4000 })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Não foi possível carregar as reservas.");

  mockAvailability();
  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(await screen.findByText(emptyDay)).toBeInTheDocument();
  expect(screen.queryByText(requestFailure)).not.toBeInTheDocument();
}, 10000);

test.each([
  { key: "ArrowLeft", shift: false, date: "30 de janeiro de 2030" },
  { key: "ArrowRight", shift: false, date: "1 de fevereiro de 2030" },
  { key: "ArrowUp", shift: false, date: "24 de janeiro de 2030" },
  { key: "ArrowDown", shift: false, date: "7 de fevereiro de 2030" },
  { key: "Home", shift: false, date: "27 de janeiro de 2030" },
  { key: "End", shift: false, date: "2 de fevereiro de 2030" },
  { key: "PageUp", shift: false, date: "31 de dezembro de 2029" },
  { key: "PageDown", shift: false, date: "28 de fevereiro de 2030" },
  { key: "PageUp", shift: true, date: "31 de janeiro de 2029" },
  { key: "PageDown", shift: true, date: "31 de janeiro de 2031" },
])("move o foco (sem escolher datas) para $date ao usar $key (Shift: $shift)", async ({ key, shift, date }) => {
  mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  selectedDay().focus();

  await userEvent.keyboard(shift ? `{Shift>}{${key}}{/Shift}` : `{${key}}`);
  await screen.findByText(emptyDay);

  expect(selectedDay()).toHaveAccessibleName(new RegExp(date));
  expect(selectedDay()).toHaveFocus();
  expect(selectedDay()).toHaveAttribute("tabindex", "0");
  expect(period()).toBe("-|-");
});

test("tecla não usada preserva seleção, foco e não refaz a consulta", async () => {
  const calls = mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  const day = selectedDay();
  day.focus();

  await userEvent.keyboard("{Escape}");
  expect(selectedDay()).toBe(day);
  expect(day).toHaveFocus();
  expect(calls).toHaveLength(1);
});

test("aborta o mês anterior e ignora resposta atrasada", async () => {
  const january = Promise.withResolvers<void>();
  const calls = mockAvailability(async ({ request }) => {
    if (new URL(request.url).searchParams.get("month") === "2030-01") {
      await january.promise;
      return HttpResponse.json([]);
    }
    return HttpResponse.json([booking(new Date(2030, 1, 1, 10), new Date(2030, 1, 1, 11))]);
  });
  renderRoutes(routes, "/");
  await waitFor(() => expect(calls).toHaveLength(1));

  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  await waitFor(() => expect(calls[0]?.signal.aborted).toBe(true));
  expect(await screen.findByText("10:00 – 11:00")).toBeInTheDocument();

  await act(async () => january.resolve());
  expect(screen.getByText("10:00 – 11:00")).toBeInTheDocument();
  expect(screen.queryByText(emptyDay)).not.toBeInTheDocument();
});

test("aborta ao trocar de sala ou desmontar e não mostra dados da sala anterior", async () => {
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const calls = mockAvailability(async ({ request }) => {
    const room = new URL(request.url).pathname.split("/")[3];
    await gates[room === "sala-1" ? 0 : 1]!.promise;
    return HttpResponse.json(room === "sala-1" ? [booking(new Date(2030, 0, 31, 9), new Date(2030, 0, 31, 10))] : []);
  });
  const { router, unmount } = renderRoutes(routes, "/?room=sala-1");
  await waitFor(() => expect(calls).toHaveLength(1));

  await act(async () => router.navigate("/?room=sala-2"));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(calls[0]?.signal.aborted).toBe(true);
  expect(calls[1]?.path).toBe("/api/resources/sala-2/bookings");
  expect(screen.getByText("Carregando reservas...")).toBeInTheDocument();

  await act(async () => gates[0]!.resolve());
  expect(screen.queryByText("09:00 – 10:00")).not.toBeInTheDocument();
  expect(screen.getByText("Carregando reservas...")).toBeInTheDocument();

  unmount();
  await waitFor(() => expect(calls[1]?.signal.aborted).toBe(true));
});

test("Shift+PageUp não leva a ano anterior a 2000 e não consulta a API", async () => {
  vi.setSystemTime(new Date(2000, 5, 15, 12));
  const calls = mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  selectedDay().focus();

  await userEvent.keyboard("{Shift>}{PageUp}{/Shift}");
  expect(selectedDay()).toHaveAccessibleName(/15 de junho de 2000/);
  expect(calls.every(({ month }) => month === "2000-06")).toBe(true);
});

const futureDay = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });

test("1 clique já é 1 dia; o 2º clique estende; o mesmo dia não muda; anterior reinicia; vários dias recomeça", async () => {
  mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));

  await userEvent.click(futureDay("segunda-feira, 4 de fevereiro"));
  expect(period()).toBe("2030-02-04|-");
  expect(futureDay("segunda-feira, 4 de fevereiro")).toHaveAccessibleName(/início e fim do período \(1 dia\)/);
  expect(screen.getByRole("status")).toHaveTextContent("Período de 4 de fev., 1 dia.");
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Limpar datas" })).toBeEnabled();
  await userEvent.click(futureDay("segunda-feira, 4 de fevereiro"));
  expect(period()).toBe("2030-02-04|-");
  await userEvent.click(futureDay("quinta-feira, 7 de fevereiro"));
  expect(period()).toBe("2030-02-04|2030-02-07");
  expect(futureDay("segunda-feira, 4 de fevereiro")).toHaveAccessibleName(/início do período/);
  expect(futureDay("terça-feira, 5 de fevereiro")).toHaveAccessibleName(/no período/);
  expect(futureDay("quinta-feira, 7 de fevereiro")).toHaveAccessibleName(/fim do período/);
  expect(within(futureDay("terça-feira, 5 de fevereiro").parentElement!).queryByText("5")).not.toBeNull();
  expect(futureDay("terça-feira, 5 de fevereiro").parentElement).toHaveAttribute("aria-selected", "true");
  expect(futureDay("sexta-feira, 8 de fevereiro").parentElement).toHaveAttribute("aria-selected", "false");
  expect(screen.getByRole("status")).toHaveTextContent("Período de 4 a 7 de fev., 4 dias.");
  expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(4);

  await userEvent.click(futureDay("sexta-feira, 15 de fevereiro"));
  expect(period()).toBe("2030-02-15|-");
  await userEvent.click(futureDay("sexta-feira, 15 de fevereiro"));
  expect(period()).toBe("2030-02-15|-");
  await userEvent.click(futureDay("quarta-feira, 13 de fevereiro"));
  expect(period()).toBe("2030-02-13|-");
  await userEvent.click(futureDay("sexta-feira, 15 de fevereiro"));
  await userEvent.click(futureDay("sábado, 16 de fevereiro"));
  expect(period()).toBe("2030-02-16|-");
});

test("Enter e Espaço escolhem o período pelo teclado", async () => {
  mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  selectedDay().focus();
  await userEvent.keyboard("{ArrowRight}{Enter}");
  expect(period()).toBe("2030-02-01|-");
  await userEvent.keyboard("{ArrowRight}{ArrowRight} ");
  expect(period()).toBe("2030-02-01|2030-02-03");
});

test("dias passados e os além de início + 30 não são clicáveis; Limpar datas zera", async () => {
  mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);

  expect(day(/^quarta-feira, 30 de janeiro/)).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(day(/^quarta-feira, 30 de janeiro/));
  expect(period()).toBe("-|-");
  expect(screen.getByRole("button", { name: "Limpar datas" })).toBeDisabled();

  await userEvent.click(day(/^quinta-feira, 31 de janeiro/));
  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(day(/^sábado, 2 de março/)).toHaveAttribute("aria-disabled", "false");
  expect(day(/^domingo, 3 de março/)).toHaveAttribute("aria-disabled", "true");
  await userEvent.click(day(/^domingo, 3 de março/));
  expect(period()).toBe("2030-01-31|-");

  await userEvent.click(screen.getByRole("button", { name: "Limpar datas" }));
  expect(period()).toBe("-|-");
  expect(day(/^domingo, 3 de março/)).toHaveAttribute("aria-disabled", "false");
});

test("passar o mouse e mover o foco não consultam a agenda; o período que cruza o mês busca 2 meses", async () => {
  const calls = mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  await userEvent.click(day(/^quinta-feira, 31 de janeiro/));
  expect(calls).toHaveLength(1);

  for (let dayOfMonth = 1; dayOfMonth <= 20; dayOfMonth += 1) {
    await userEvent.hover(screen.queryAllByRole("button", { name: new RegExp(`, ${dayOfMonth} de janeiro`) })[0] ?? document.body);
  }
  selectedDay().focus();
  await userEvent.keyboard("{ArrowLeft}{ArrowRight}");
  expect(calls).toHaveLength(1);

  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  await userEvent.click(day(/^sexta-feira, 1 de fevereiro/));
  expect(period()).toBe("2030-01-31|2030-02-01");
  await waitFor(() => expect(calls.map(({ month }) => month).sort()).toEqual(["2030-01", "2030-02"]));
  expect(calls.length).toBeLessThanOrEqual(2);
});

test("a ocupação lista as reservas de cada dia do período, inclusive na virada do mês", async () => {
  const bookings = [
    booking(new Date(2030, 0, 31, 22), new Date(2030, 1, 1, 0)),
    booking(new Date(2030, 1, 1, 9), new Date(2030, 1, 1, 10), "PENDING"),
  ];
  mockAvailability(() => HttpResponse.json(bookings));
  renderRoutes(routes, "/");
  await screen.findByRole("grid");
  await userEvent.click(day(/^quinta-feira, 31 de janeiro/));
  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  await userEvent.click(day(/^sexta-feira, 1 de fevereiro/));

  expect(await screen.findByText(/31\/01.*22:00.*01\/02.*00:00/)).toBeInTheDocument();
  expect(screen.getByText("09:00 – 10:00")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Período de 31 de jan. a 1 de fev., 2 dias. 2 reservas: 1 pendente e 1 aprovada.");
});
