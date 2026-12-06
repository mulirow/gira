import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { useSearchParams } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { AvailabilityCalendar } from "@/features/bookings/availability-calendar";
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
  return <AvailabilityCalendar resourceId={params.get("room") ?? "sala-1"} />;
}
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

function selectedDay() {
  const grid = screen.getByRole("grid", { name: "Reservas existentes" });
  return within(within(grid).getByRole("gridcell", { selected: true })).getByRole("button");
}

test("consulta a sala e o mês e anuncia o carregamento e o dia livre", async () => {
  const gate = Promise.withResolvers<void>();
  const calls = mockAvailability(async () => {
    await gate.promise;
    return HttpResponse.json([]);
  });
  renderRoutes(routes, "/?room=sala-9");

  expect(screen.getByText("Carregando reservas...")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(/Carregando reservas para .*31 de janeiro/);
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

  await userEvent.click(screen.getByRole("button", { name: /30 de janeiro/ }));
  expect(screen.queryByText("08:00 – 09:00")).not.toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(selectedDay()).toHaveAccessibleName(/30 de janeiro.*1 reserva/);

  await userEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
  expect(screen.getByRole("heading", { name: /1 de fevereiro/ })).toBeInTheDocument();
  expect(await screen.findByText(/31\/01.*23:00.*01\/02.*01:00/)).toBeInTheDocument();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(calls.at(-1)?.month).toBe("2030-02");

  await userEvent.click(screen.getByRole("button", { name: "Mês anterior" }));
  await screen.findByText(emptyDay);
  expect(selectedDay()).toHaveAccessibleName(/1 de janeiro.*0 reservas/);
});

test.each([
  ["404", () => HttpResponse.json({ code: "RESOURCE_NOT_FOUND", message: "x" }, { status: 404 })],
  ["5xx", () => HttpResponse.json({ code: "INTERNAL", message: "x" }, { status: 503 })],
])("mostra o erro de carregamento após %s", async (_name, respond) => {
  mockAvailability(respond);
  renderRoutes(routes, "/");
  expect(await screen.findByText(requestFailure, {}, { timeout: 4000 })).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent(/Não foi possível carregar as reservas para .*31 de janeiro/);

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
])("move seleção e foco para $date ao usar $key (Shift: $shift)", async ({ key, shift, date }) => {
  mockAvailability();
  renderRoutes(routes, "/");
  await screen.findByText(emptyDay);
  selectedDay().focus();

  await userEvent.keyboard(shift ? `{Shift>}{${key}}{/Shift}` : `{${key}}`);
  await screen.findByText(emptyDay);

  expect(selectedDay()).toHaveAccessibleName(new RegExp(date));
  expect(selectedDay()).toHaveFocus();
  expect(selectedDay()).toHaveAttribute("tabindex", "0");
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
