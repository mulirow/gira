import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RequireRole } from "@/features/auth/require-role";
import { ReviewPage } from "@/pages/review-page";
import { me, mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const manager = { ...me, managedCoordinationIds: ["c1"] };
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-06-10T15:00:00.000Z"));
});
afterEach(() => vi.useRealTimers());

function item(id: string, overrides: Record<string, unknown> = {}) {
  const { startsAt = "2030-06-11T13:00:00.000Z", endsAt = "2030-06-11T14:00:00.000Z" } = overrides as { startsAt?: string; endsAt?: string };
  return {
    id,
    resourceId: "r1",
    startsAt,
    endsAt,
    days: [{ startsAt, endsAt }],
    status: "PENDING",
    rejectionReason: null,
    createdAt: "2030-06-01T12:00:00.000Z",
    resource: { id: "r1", name: `Sala ${id}`, coordinationId: "c1", coordinationName: "Coord A" },
    requester: { id: "u9", name: "Ana Aluna", email: "ana@example.test" },
    ...overrides,
  };
}

function mockReview(list: unknown[]) {
  mockMe(manager);
  server.use(http.get("/api/bookings/review", () => HttpResponse.json(list)));
}
const routes = [{ element: <RequireRole role="manager" />, children: [{ path: "/review", element: <ReviewPage /> }] }, { path: "/dashboard", element: <p>painel</p> }];

test("sem papel de gestor volta ao painel e não chama /api/bookings/review", async () => {
  mockMe(me);
  let calls = 0;
  server.use(http.get("/api/bookings/review", () => { calls += 1; return HttpResponse.json([]); }));
  const { router } = renderRoutes(routes, "/review");
  expect(await screen.findByText("painel")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(calls).toBe(0);
});

test("lista com contagem, solicitante como texto e vazio", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  mockReview([item("b1", { requester: { id: "u9", name: evil, email: evil } }), item("b2", { status: "APPROVED" })]);
  const { container } = renderRoutes(routes, "/review");
  expect(await screen.findByText("2 solicitações")).toBeInTheDocument();
  expect(screen.getByText(new RegExp(evil.replace(/[()]/g, "\\$&")), { selector: "dd" })).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
  expect(screen.queryByRole("link", { name: /ana@/ })).not.toBeInTheDocument();
});

test("vazio", async () => {
  mockReview([]);
  renderRoutes(routes, "/review");
  expect(await screen.findByText("Nenhuma solicitação pendente ou reserva confirmada futura")).toBeInTheDocument();
});

test("aprovar é direto, 1 chamada sem body, e a lista é atualizada", async () => {
  mockReview([item("b1")]);
  const calls: string[] = [];
  const gate = Promise.withResolvers<void>();
  server.use(http.post("/api/bookings/:id/approve", async ({ request }) => {
    calls.push(new URL(request.url).pathname + (await request.text()));
    await gate.promise;
    return HttpResponse.json({});
  }));
  renderRoutes(routes, "/review");
  await userEvent.dblClick(await screen.findByRole("button", { name: "Aprovar solicitação de Sala b1" }));
  expect(screen.getByRole("button", { name: "Recusar" })).toBeDisabled();
  gate.resolve();
  expect(await screen.findAllByText("Solicitação aprovada")).not.toHaveLength(0);
  expect(calls).toEqual(["/api/bookings/b1/approve"]);
});

test("recusa exige motivo de 1 a 300 caracteres após trim e envia só { reason }", async () => {
  mockReview([item("b1")]);
  const bodies: unknown[] = [];
  server.use(http.post("/api/bookings/:id/reject", async ({ request }) => { bodies.push(await request.json()); return HttpResponse.json({}); }));
  renderRoutes(routes, "/review");
  await userEvent.click(await screen.findByRole("button", { name: "Recusar" }));
  const reason = screen.getByRole("textbox", { name: "Motivo da recusa" });

  await userEvent.type(reason, "   ");
  await userEvent.click(screen.getByRole("button", { name: "Confirmar recusa" }));
  await waitFor(() => expect(reason).toBeInvalid());
  expect(reason).toHaveAccessibleDescription(/Preencha este campo/);
  expect(bodies).toEqual([]);

  await userEvent.clear(reason);
  await userEvent.click(reason);
  await userEvent.paste("a".repeat(301));
  expect(screen.getByText("301/300")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirmar recusa" }));
  await waitFor(() => expect(reason).toHaveAccessibleDescription(/no máximo 300/));
  expect(bodies).toEqual([]);

  await userEvent.clear(reason);
  await userEvent.click(reason);
  await userEvent.paste(`  ${"a".repeat(300)}  `);
  expect(screen.getByText("300/300")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Confirmar recusa" }));
  expect(await screen.findByText("Solicitação recusada")).toBeInTheDocument();
  expect(bodies).toEqual([{ reason: "a".repeat(300) }]);
});

test("cancelar reserva pede confirmação e faz 1 chamada", async () => {
  mockReview([item("b1", { status: "APPROVED" })]);
  let calls = 0;
  server.use(http.post("/api/bookings/:id/manager-cancel", () => { calls += 1; return HttpResponse.json({}); }));
  renderRoutes(routes, "/review");
  await userEvent.click(await screen.findByRole("button", { name: "Cancelar reserva" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
  expect(calls).toBe(0);
  await userEvent.click(screen.getByRole("button", { name: "Cancelar reserva" }));
  await userEvent.dblClick(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar cancelamento" }));
  expect(await screen.findByText("Reserva cancelada")).toBeInTheDocument();
  expect(calls).toBe(1);
});

test("reserva já iniciada não oferece cancelar", async () => {
  mockReview([item("b1", { status: "APPROVED", startsAt: "2030-06-10T14:00:00.000Z", endsAt: "2030-06-10T16:00:00.000Z" })]);
  renderRoutes(routes, "/review");
  await screen.findByText("1 solicitação");
  expect(screen.queryByRole("button", { name: "Cancelar reserva" })).not.toBeInTheDocument();
});

test("409 mostra a mensagem do backend", async () => {
  mockReview([item("b1")]);
  server.use(http.post("/api/bookings/:id/approve", () => HttpResponse.json({ code: "BOOKING_NOT_PENDING", message: "Já foi analisada." }, { status: 409 })));
  renderRoutes(routes, "/review");
  await userEvent.click(await screen.findByRole("button", { name: "Aprovar solicitação de Sala b1" }));
  expect(await screen.findByText("Já foi analisada.")).toBeInTheDocument();
});

test("403 mostra a mensagem, refaz /api/me e remove o cache da revisão", async () => {
  mockReview([item("b1")]);
  let meCalls = 0;
  server.use(
    http.get("/api/me", () => { meCalls += 1; return HttpResponse.json(manager); }),
    http.post("/api/bookings/:id/approve", () => HttpResponse.json({ code: "FORBIDDEN", message: "Sem permissão." }, { status: 403 })),
  );
  const { queryClient } = renderRoutes(routes, "/review");
  await userEvent.click(await screen.findByRole("button", { name: "Aprovar solicitação de Sala b1" }));
  expect(await screen.findByText("Sem permissão.")).toBeInTheDocument();
  await waitFor(() => expect(meCalls).toBeGreaterThan(1));
  expect(queryClient.getQueryCache().findAll({ queryKey: ["bookings", "review"] }).filter((q) => q.state.data !== undefined)).toHaveLength(0);
});

test("a fila mostra todos os dias do pedido e aprova o pedido inteiro", async () => {
  mockReview([
    item("b1", {
      startsAt: "2030-06-11T01:00:00.000Z",
      endsAt: "2030-06-11T04:00:00.000Z",
      days: [
        { startsAt: "2030-06-11T01:00:00.000Z", endsAt: "2030-06-11T03:00:00.000Z" },
        { startsAt: "2030-06-11T03:00:00.000Z", endsAt: "2030-06-11T04:00:00.000Z" },
      ],
    }),
  ]);
  renderRoutes(routes, "/review");
  expect(await screen.findByText("seg., 10/6 22:00–24:00")).toBeInTheDocument();
  expect(screen.getByText("ter., 11/6 00:00–01:00")).toBeInTheDocument();
  expect(screen.getByText("10 a 11 de jun.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /Aprovar/ })).toBeInTheDocument();
});
