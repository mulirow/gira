import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { ManageResourcesPage } from "@/pages/manage-resources-page";
import { me, mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const manager = { ...me, managedCoordinationIds: ["c1"] };
const resource = { id: "r1", coordinationId: "c1", coordinationName: "Coordenação A", name: "Sala 1", description: "Desc", operationalStatus: "AVAILABLE" };
const routes = [{ path: "/resources/manage", element: <ManageResourcesPage /> }];

function mockManaged(resources: unknown[] = [resource]) {
  mockMe(manager);
  server.use(http.get("/api/resources/managed", () => HttpResponse.json([{ coordination: { id: "c1", name: "Coordenação A" }, resources }])));
}

test("gestor sem coordenação ativa vê o estado vazio e nenhuma chamada a /managed", async () => {
  mockMe(me);
  let calls = 0;
  server.use(http.get("/api/resources/managed", () => { calls += 1; return HttpResponse.json([]); }));
  renderRoutes(routes, "/resources/manage");
  await screen.findByRole("heading", { name: "Gerenciar salas" });
  expect(calls).toBe(0);
});

test("lista vazia da API mostra o aviso", async () => {
  mockMe(manager);
  server.use(http.get("/api/resources/managed", () => HttpResponse.json([])));
  renderRoutes(routes, "/resources/manage");
  expect(await screen.findByText("Você não gerencia nenhuma coordenação ativa")).toBeInTheDocument();
});

test("coordenação sem salas mostra o vazio e o cadastro", async () => {
  mockManaged([]);
  renderRoutes(routes, "/resources/manage");
  expect(await screen.findByText("Ainda não há salas cadastradas nesta coordenação.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Cadastrar" })).toBeInTheDocument();
});

test("cadastro valida no cliente e não chama a API", async () => {
  mockManaged();
  let calls = 0;
  server.use(http.post("/api/resources", () => { calls += 1; return HttpResponse.json({}, { status: 201 }); }));
  renderRoutes(routes, "/resources/manage");
  await userEvent.click(await screen.findByRole("button", { name: "Cadastrar" }));

  const name = screen.getByRole("textbox", { name: "Nome" });
  await waitFor(() => expect(name).toBeInvalid());
  expect(name).toHaveAccessibleDescription("Use pelo menos 2 caracteres.");
  expect(calls).toBe(0);
});

test("cadastro envia o contrato, mostra toast e limpa o formulário", async () => {
  mockManaged();
  let body: unknown;
  server.use(http.post("/api/resources", async ({ request }) => { body = await request.json(); return HttpResponse.json({}, { status: 201 }); }));
  renderRoutes(routes, "/resources/manage");
  await userEvent.type(await screen.findByRole("textbox", { name: "Nome" }), " Sala nova ");
  await userEvent.type(screen.getByRole("textbox", { name: "Descrição" }), "Boa sala");
  await userEvent.selectOptions(screen.getByLabelText("Condição inicial"), "BROKEN");
  await userEvent.click(screen.getByRole("button", { name: "Cadastrar" }));

  expect(await screen.findByText("Sala cadastrada.")).toBeInTheDocument();
  expect(body).toEqual({ coordinationId: "c1", name: "Sala nova", description: "Boa sala", operationalStatus: "BROKEN" });
  expect(screen.getByRole("textbox", { name: "Nome" })).toHaveValue("");
});

test("409 de nome repetido aparece no campo nome", async () => {
  mockManaged();
  server.use(http.post("/api/resources", () => HttpResponse.json({ code: "RESOURCE_NAME_TAKEN", message: "x" }, { status: 409 })));
  renderRoutes(routes, "/resources/manage");
  await userEvent.type(await screen.findByRole("textbox", { name: "Nome" }), "Sala 1");
  await userEvent.type(screen.getByRole("textbox", { name: "Descrição" }), "Descrição");
  await userEvent.click(screen.getByRole("button", { name: "Cadastrar" }));

  const name = screen.getByRole("textbox", { name: "Nome" });
  await waitFor(() => expect(name).toBeInvalid());
  expect(name).toHaveAccessibleDescription("Já existe uma sala com esse nome nesta coordenação.");
});

test("troca a condição da sala", async () => {
  mockManaged();
  let received: { path: string; body: unknown } | undefined;
  server.use(
    http.patch("/api/resources/:id/status", async ({ request }) => {
      received = { path: new URL(request.url).pathname, body: await request.json() };
      return HttpResponse.json({});
    }),
  );
  renderRoutes(routes, "/resources/manage");
  await userEvent.selectOptions(await screen.findByLabelText("Condição operacional de Sala 1"), "IN_MAINTENANCE");
  await userEvent.click(screen.getByRole("button", { name: "Salvar" }));

  expect(await screen.findByText("Condição operacional atualizada.")).toBeInTheDocument();
  expect(received).toEqual({ path: "/api/resources/r1/status", body: { operationalStatus: "IN_MAINTENANCE" } });
});

test("exclusão só acontece após confirmar, com exatamente 1 chamada", async () => {
  mockManaged();
  let calls = 0;
  server.use(http.delete("/api/resources/:id", () => { calls += 1; return new HttpResponse(null, { status: 204 }); }));
  renderRoutes(routes, "/resources/manage");

  await userEvent.click(await screen.findByRole("button", { name: "Excluir sala Sala 1" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(within(dialog).getByText(/A exclusão é permanente/)).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(calls).toBe(0);

  await userEvent.click(screen.getByRole("button", { name: "Excluir sala Sala 1" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar exclusão" }));
  expect(await screen.findByText("Sala excluída.")).toBeInTheDocument();
  expect(calls).toBe(1);
});

test("409 de histórico mostra a mensagem do backend", async () => {
  mockManaged();
  server.use(http.delete("/api/resources/:id", () => HttpResponse.json({ code: "RESOURCE_HAS_BOOKINGS", message: "Sala com histórico de reservas." }, { status: 409 })));
  renderRoutes(routes, "/resources/manage");
  await userEvent.click(await screen.findByRole("button", { name: "Excluir sala Sala 1" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar exclusão" }));
  expect(await screen.findByText("Sala com histórico de reservas.")).toBeInTheDocument();
});

test("403 em ação de gestor refaz GET /api/me e mostra a mensagem", async () => {
  mockManaged();
  let meCalls = 0;
  server.use(
    http.get("/api/me", () => { meCalls += 1; return HttpResponse.json(manager); }),
    http.delete("/api/resources/:id", () => HttpResponse.json({ code: "FORBIDDEN", message: "Sem permissão." }, { status: 403 })),
  );
  renderRoutes(routes, "/resources/manage");
  await userEvent.click(await screen.findByRole("button", { name: "Excluir sala Sala 1" }));
  const before = meCalls;
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar exclusão" }));
  expect(await screen.findByText("Sem permissão.")).toBeInTheDocument();
  await waitFor(() => expect(meCalls).toBeGreaterThan(before));
});

test("403 na query /managed: uma única chamada", async () => {
  mockMe(manager);
  let calls = 0;
  server.use(http.get("/api/resources/managed", () => { calls += 1; return HttpResponse.json({ code: "FORBIDDEN", message: "x" }, { status: 403 }); }));
  renderRoutes(routes, "/resources/manage");
  await waitFor(() => expect(calls).toBe(1));
  await new Promise((resolve) => setTimeout(resolve, 1500));
  expect(calls).toBe(1);
});

test("nome e descrição são texto puro", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  mockManaged([{ ...resource, name: evil, description: evil }]);
  const { container } = renderRoutes(routes, "/resources/manage");
  expect(await screen.findByRole("heading", { name: evil })).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
});
