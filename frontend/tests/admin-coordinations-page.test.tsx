import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { AdminCoordinationsPage } from "@/pages/admin-coordinations-page";
import { me, mockMe, renderRoutes } from "./helpers";
import { RequireRole } from "@/features/auth/require-role";
import { server } from "./server";

const RequireAdmin = () => <RequireRole role="admin" />;

const admin = { ...me, isAdmin: true };
const maria = { id: "u2", name: "Maria Gestora", email: "gestora@example.test" };
const archived = { id: "c0", name: "Arquivada X", isActive: false, resourceCount: 0, managers: [] };
const active = { id: "c1", name: "Coordenação A", isActive: true, resourceCount: 3, managers: [maria] };
const other = { id: "c2", name: "Coordenação B", isActive: true, resourceCount: 1, managers: [] };

const routes = [{ path: "/admin/coordinations", element: <AdminCoordinationsPage /> }];
const url = (request: Request) => new URL(request.url);

function mockList(list: unknown[] = [archived, active, other]) {
  mockMe(admin);
  server.use(http.get("/api/admin/coordinations", () => HttpResponse.json(list)));
}

const error = (status: number, code: string, message: string) => HttpResponse.json({ code, message }, { status });

test("sem coordenações mostra o vazio inicial", async () => {
  mockList([]);
  renderRoutes(routes, "/admin/coordinations");
  expect(await screen.findByText("Crie a primeira coordenação")).toBeInTheDocument();
});

test("seleciona a primeira ativa por padrão e mostra contagens e badges", async () => {
  mockList();
  renderRoutes(routes, "/admin/coordinations");
  const detail = await screen.findByRole("region", { name: "Coordenação A" });
  expect(within(detail).getByText("Maria Gestora")).toBeInTheDocument();
  const nav = screen.getByRole("navigation", { name: "Coordenações cadastradas" });
  expect(within(nav).getByRole("link", { name: /Coordenação A/ })).toHaveAttribute("aria-current", "page");
  expect(within(nav).getByText("3 salas · 1 gestor")).toBeInTheDocument();
  expect(within(nav).getByText("Arquivada")).toBeInTheDocument();
});

test("seleciona pela URL; valor inválido ou desconhecido cai na primeira ativa", async () => {
  mockList();
  const { unmount } = renderRoutes(routes, "/admin/coordinations?coordinationId=c2");
  expect(await screen.findByRole("region", { name: "Coordenação B" })).toBeInTheDocument();
  unmount();
  renderRoutes(routes, "/admin/coordinations?coordinationId=..%2Fx");
  expect(await screen.findByRole("region", { name: "Coordenação A" })).toBeInTheDocument();
});

test("coordenação arquivada oferece restaurar e não mostra gestores", async () => {
  mockList();
  let restored = 0;
  server.use(http.post("/api/admin/coordinations/:id/restore", () => { restored += 1; return HttpResponse.json({}); }));
  renderRoutes(routes, "/admin/coordinations?coordinationId=c0");
  await userEvent.click(await screen.findByRole("button", { name: "Restaurar coordenação" }));
  expect(await screen.findByText("Coordenação restaurada.")).toBeInTheDocument();
  expect(restored).toBe(1);
  expect(screen.queryByText("Atribuir gestor")).not.toBeInTheDocument();
});

test("cria coordenação, valida e mostra 409 de nome no campo", async () => {
  mockList();
  let body: unknown;
  server.use(http.post("/api/admin/coordinations", async ({ request }) => {
    body = await request.json();
    return (body as { name: string }).name === "Repetida" ? error(409, "COORDINATION_NAME_TAKEN", "x") : HttpResponse.json({}, { status: 201 });
  }));
  renderRoutes(routes, "/admin/coordinations");
  const field = await screen.findByRole("textbox", { name: "Nome da nova coordenação" });

  await userEvent.click(screen.getByRole("button", { name: "Criar coordenação" }));
  await waitFor(() => expect(field).toBeInvalid());
  expect(body).toBeUndefined();

  await userEvent.type(field, "Repetida");
  await userEvent.click(screen.getByRole("button", { name: "Criar coordenação" }));
  await waitFor(() => expect(field).toHaveAccessibleDescription("Já existe uma coordenação com esse nome."));

  await userEvent.clear(field);
  await userEvent.type(field, " Nova ");
  await userEvent.click(screen.getByRole("button", { name: "Criar coordenação" }));
  expect(await screen.findByText("Coordenação criada.")).toBeInTheDocument();
  expect(body).toEqual({ name: "Nova" });
});

test("renomeia e mostra 409 de nome repetido no campo", async () => {
  mockList();
  const names: string[] = [];
  server.use(http.patch("/api/admin/coordinations/:id", async ({ request }) => {
    const { name } = (await request.json()) as { name: string };
    names.push(name);
    return name === "Coordenação B" ? error(409, "COORDINATION_NAME_TAKEN", "x") : HttpResponse.json({});
  }));
  renderRoutes(routes, "/admin/coordinations");
  const field = await screen.findByRole("textbox", { name: "Nome da coordenação" });
  expect(field).toHaveValue("Coordenação A");

  await userEvent.clear(field);
  await userEvent.type(field, "Coordenação B");
  await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
  await waitFor(() => expect(field).toHaveAccessibleDescription("Já existe uma coordenação com esse nome."));

  await userEvent.clear(field);
  await userEvent.type(field, "Renomeada");
  await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
  expect(await screen.findByText("Coordenação atualizada.")).toBeInTheDocument();
  expect(names).toEqual(["Coordenação B", "Renomeada"]);
});

test("busca com menos de 2 caracteres não chama a API", async () => {
  mockList();
  let calls = 0;
  server.use(http.get("/api/admin/coordinations/:id/manager-candidates", () => { calls += 1; return HttpResponse.json([]); }));
  renderRoutes(routes, "/admin/coordinations");
  const search = await screen.findByRole("searchbox", { name: "Buscar usuário por nome ou e-mail" });
  await userEvent.type(search, "a");
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));

  await waitFor(() => expect(search).toBeInvalid());
  expect(search).toHaveAccessibleDescription("Use pelo menos 2 caracteres.");
  expect(calls).toBe(0);
});

test("busca só no envio, sem o termo na URL; vazio e atribuição", async () => {
  mockList();
  const requests: string[] = [];
  let assigned: string | undefined;
  let meCalls = 0;
  server.use(
    http.get("/api/me", () => { meCalls += 1; return HttpResponse.json(admin); }),
    http.get("/api/admin/coordinations/:id/manager-candidates", ({ request }) => {
      requests.push(url(request).pathname + url(request).search);
      return HttpResponse.json(url(request).searchParams.get("q") === "zzz" ? [] : [{ id: "u9", name: "João Candidato", email: "joao@example.test" }]);
    }),
    http.put("/api/admin/coordinations/:id/managers/:userId", ({ request }) => { assigned = url(request).pathname; return new HttpResponse(null, { status: 204 }); }),
  );
  const { router } = renderRoutes(routes, "/admin/coordinations");
  const search = await screen.findByRole("searchbox", { name: "Buscar usuário por nome ou e-mail" });

  await userEvent.type(search, "zz");
  expect(requests).toEqual([]);
  await userEvent.type(search, "z");
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
  expect(await screen.findByText("Nenhum usuário disponível encontrado.")).toBeInTheDocument();
  expect(router.state.location.search).toBe("");

  await userEvent.clear(search);
  await userEvent.type(search, "joao");
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
  const before = meCalls;
  await userEvent.click(await screen.findByRole("button", { name: "Atribuir João Candidato como gestor" }));

  expect(await screen.findByText("Gestor atribuído à coordenação.")).toBeInTheDocument();
  expect(assigned).toBe("/api/admin/coordinations/c1/managers/u9");
  await waitFor(() => expect(meCalls).toBeGreaterThan(before));
  expect(screen.queryByText("joao@example.test")).not.toBeInTheDocument();
  expect(requests).toEqual(["/api/admin/coordinations/c1/manager-candidates?q=zzz", "/api/admin/coordinations/c1/manager-candidates?q=joao"]);
});

test("limpar a busca remove os candidatos do cache", async () => {
  mockList();
  server.use(http.get("/api/admin/coordinations/:id/manager-candidates", () => HttpResponse.json([{ id: "u9", name: "João Candidato", email: "joao@example.test" }])));
  const { queryClient } = renderRoutes(routes, "/admin/coordinations");
  await userEvent.type(await screen.findByRole("searchbox", { name: "Buscar usuário por nome ou e-mail" }), "joao");
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
  await screen.findByText("joao@example.test");
  expect(queryClient.getQueryCache().findAll({ queryKey: ["admin", "coordinations", "c1", "candidates"] })).toHaveLength(1);

  await userEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
  expect(screen.queryByText("joao@example.test")).not.toBeInTheDocument();
  const withData = queryClient.getQueryCache().findAll({ queryKey: ["admin", "coordinations", "c1", "candidates"] }).filter((query) => query.state.data !== undefined);
  expect(withData).toHaveLength(0);
});

test("remover gestor só dispara depois de confirmar, em 1 chamada", async () => {
  mockList();
  let calls = 0;
  server.use(http.delete("/api/admin/coordinations/:id/managers/:userId", () => { calls += 1; return new HttpResponse(null, { status: 204 }); }));
  renderRoutes(routes, "/admin/coordinations");

  await userEvent.click(await screen.findByRole("button", { name: "Remover Maria Gestora desta coordenação" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
  expect(calls).toBe(0);

  await userEvent.click(screen.getByRole("button", { name: "Remover Maria Gestora desta coordenação" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar remoção" }));
  expect(await screen.findByText("Acesso de gestor removido para esta coordenação.")).toBeInTheDocument();
  expect(calls).toBe(1);
});

test("arquivar pede confirmação e mostra a mensagem do 409", async () => {
  mockList();
  let calls = 0;
  server.use(http.post("/api/admin/coordinations/:id/archive", () => { calls += 1; return error(409, "COORDINATION_HAS_ACTIVE_BOOKINGS", "Há reservas ativas."); }));
  renderRoutes(routes, "/admin/coordinations");

  await userEvent.click(await screen.findByRole("button", { name: "Arquivar coordenação" }));
  expect(calls).toBe(0);
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar arquivamento" }));
  expect(await screen.findByText("Há reservas ativas.")).toBeInTheDocument();
  expect(calls).toBe(1);
});

test("excluir pede confirmação e dispara 1 chamada", async () => {
  mockList();
  let calls = 0;
  server.use(http.delete("/api/admin/coordinations/:id", () => { calls += 1; return new HttpResponse(null, { status: 204 }); }));
  renderRoutes(routes, "/admin/coordinations");

  await userEvent.click(await screen.findByRole("button", { name: "Excluir coordenação permanentemente" }));
  expect(calls).toBe(0);
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar exclusão permanente" }));
  expect(await screen.findByText("Coordenação e salas sem reservas excluídas.")).toBeInTheDocument();
  expect(calls).toBe(1);
});

test("usuário sem papel de admin não faz nenhuma chamada a /api/admin/*", async () => {
  mockMe(me);
  const adminCalls: string[] = [];
  server.use(http.all("/api/admin/*", ({ request }) => { adminCalls.push(request.url); return HttpResponse.json([]); }));
  const { router } = renderRoutes(
    [
      { path: "/dashboard", element: <p>painel</p> },
      { element: <RequireAdmin />, children: routes },
    ],
    "/admin/coordinations",
  );
  expect(await screen.findByText("painel")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(adminCalls).toEqual([]);
});

test("nomes e e-mails são texto puro", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  mockList([{ ...active, name: evil, managers: [{ id: "u2", name: evil, email: evil }] }]);
  const { container } = renderRoutes(routes, "/admin/coordinations");
  expect(await screen.findByRole("region", { name: evil })).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByRole("button", { name: `Remover ${evil} desta coordenação` })).toBeInTheDocument();
});

test("id de gestor com '..' vindo da API nunca vira requisição", async () => {
  mockList([{ ...active, managers: [{ id: "..", name: "Gestor Estranho", email: "estranho@example.test" }] }]);
  const requests: string[] = [];
  server.events.on("request:start", ({ request }) => {
    if (request.method === "DELETE") requests.push(request.url);
  });
  renderRoutes(routes, "/admin/coordinations");

  await userEvent.click(await screen.findByRole("button", { name: "Remover Gestor Estranho desta coordenação" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar remoção" }));

  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  server.events.removeAllListeners();
  expect(requests).toEqual([]);
});

test("a coordenação recém-criada fica selecionada", async () => {
  mockMe(admin);
  const created = { id: "c9", name: "Nova", isActive: true, resourceCount: 0, managers: [] };
  let list: unknown[] = [active];
  server.use(
    http.get("/api/admin/coordinations", () => HttpResponse.json(list)),
    http.post("/api/admin/coordinations", () => {
      list = [active, created];
      return HttpResponse.json(created, { status: 201 });
    }),
  );
  const { router } = renderRoutes(routes, "/admin/coordinations");
  await userEvent.type(await screen.findByRole("textbox", { name: "Nome da nova coordenação" }), "Nova");
  await userEvent.click(screen.getByRole("button", { name: "Criar coordenação" }));

  expect(await screen.findByRole("region", { name: "Nova" })).toBeInTheDocument();
  expect(router.state.location.search).toBe("?coordinationId=c9");
  expect(screen.getByRole("link", { name: /Nova/ })).toHaveAttribute("aria-current", "page");
});
