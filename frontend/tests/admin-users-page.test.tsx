import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { AppLayout } from "@/components/app-layout";
import { RequireRole } from "@/features/auth/require-role";
import { AdminUsersPage } from "@/pages/admin-users-page";
import { me, mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const admin = { ...me, isAdmin: true };
const self = { id: "u1", name: "Maria Souza", email: "maria@example.test", isAdmin: true };
const bruno = { id: "u2", name: "Bruno Admin", email: "bruno@example.test", isAdmin: true };
const carla = { id: "u3", name: "Carla Aluna", email: "carla@example.test", isAdmin: false };

const routes = [
  {
    element: <AppLayout />,
    children: [
      { element: <RequireRole role="admin" />, children: [{ path: "/admin/users", element: <AdminUsersPage /> }] },
      { path: "/dashboard", element: <p>painel</p> },
    ],
  },
];

function mockApi(admins: unknown[] = [self, bruno]) {
  const calls = { grant: [] as string[], revoke: [] as string[], search: [] as string[] };
  mockMe(admin);
  server.use(
    http.get("/api/admin/users/admins", () => HttpResponse.json(admins)),
    http.get("/api/admin/users", ({ request }) => {
      calls.search.push(new URL(request.url).searchParams.get("q") ?? "");
      return HttpResponse.json([carla, bruno]);
    }),
    http.put("/api/admin/users/:userId/admin", ({ params }) => {
      calls.grant.push(String(params.userId));
      return HttpResponse.json({ ...carla, isAdmin: true });
    }),
    http.delete("/api/admin/users/:userId/admin", ({ params }) => {
      calls.revoke.push(String(params.userId));
      return HttpResponse.json({ ...bruno, isAdmin: false });
    }),
  );
  return calls;
}

async function search(term: string) {
  await userEvent.type(await screen.findByLabelText("Buscar usuário por nome ou e-mail"), term);
  await userEvent.click(screen.getByRole("button", { name: "Buscar" }));
}

test("lista os administradores com a marca 'você'", async () => {
  mockApi();
  renderRoutes(routes, "/admin/users");
  const list = await screen.findByRole("region", { name: /Administradores/ });
  expect(within(list).getByText("Bruno Admin")).toBeInTheDocument();
  expect(within(list).getByText("bruno@example.test")).toBeInTheDocument();
  expect(within(list).getAllByText("você")).toHaveLength(1);
});

test("remover outro administrador pede confirmação e faz 1 chamada", async () => {
  const calls = mockApi();
  renderRoutes(routes, "/admin/users");
  await userEvent.click(await screen.findByRole("button", { name: "Remover administrador Bruno Admin" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("Bruno Admin perderá o acesso de administrador.");
  expect(calls.revoke).toEqual([]);
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));
  expect(calls.revoke).toEqual([]);

  await userEvent.click(screen.getByRole("button", { name: "Remover administrador Bruno Admin" }));
  await userEvent.dblClick(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar remoção" }));
  await waitFor(() => expect(calls.revoke).toEqual(["u2"]));
  expect(await screen.findByText("Acesso de administrador removido.")).toBeInTheDocument();
});

test("com 1 administrador o botão fica desabilitado com a dica", async () => {
  mockApi([self]);
  renderRoutes(routes, "/admin/users");
  const button = await screen.findByRole("button", { name: "Remover administrador Maria Souza" });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute("title", "É preciso ter outro administrador antes");
});

test("a auto-revogação avisa, e depois a pessoa sai da tela e os dados de admin somem", async () => {
  const calls = mockApi();
  const { queryClient } = renderRoutes(routes, "/admin/users");
  await userEvent.click(await screen.findByRole("button", { name: "Remover administrador Maria Souza" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(dialog).toHaveTextContent("Você perderá o acesso de administrador");

  mockMe(me);
  await userEvent.click(within(dialog).getByRole("button", { name: "Confirmar remoção" }));
  await waitFor(() => expect(calls.revoke).toEqual(["u1"]));
  expect(await screen.findByText("painel")).toBeInTheDocument();
  await waitFor(() => expect(queryClient.getQueryCache().findAll({ queryKey: ["admin"] }).filter((query) => query.state.data !== undefined)).toHaveLength(0));
});

test("a busca exige 2 caracteres, mostra 'Administrador' ou o botão e concede com confirmação", async () => {
  const calls = mockApi();
  renderRoutes(routes, "/admin/users");
  await search("c");
  expect(await screen.findByText(/pelo menos 2/i)).toBeInTheDocument();
  expect(calls.search).toEqual([]);

  await userEvent.clear(screen.getByLabelText("Buscar usuário por nome ou e-mail"));
  await search("ca");
  const results = await screen.findByText("Carla Aluna");
  const resultList = results.closest("ul")!;
  expect(within(resultList).getByText("Administrador")).toBeInTheDocument();
  expect(calls.search).toEqual(["ca"]);

  await userEvent.click(within(resultList).getByRole("button", { name: "Tornar Carla Aluna administrador" }));
  expect(calls.grant).toEqual([]);
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar" }));
  await waitFor(() => expect(calls.grant).toEqual(["u3"]));
  expect(await screen.findByText("Usuário agora é administrador.")).toBeInTheDocument();
  expect(screen.queryByText("Carla Aluna")).not.toBeInTheDocument();
});

test("a busca não vai para a URL e 'Limpar busca' remove os resultados do cache", async () => {
  mockApi();
  const { router, queryClient } = renderRoutes(routes, "/admin/users");
  await search("carla");
  await screen.findByText("Carla Aluna");
  expect(router.state.location.search).toBe("");
  await userEvent.click(screen.getByRole("button", { name: "Limpar busca" }));
  expect(screen.queryByText("Carla Aluna")).not.toBeInTheDocument();
  expect(queryClient.getQueryCache().findAll({ queryKey: ["admin", "users", "search"] }).filter((query) => query.state.data !== undefined)).toHaveLength(0);
});

test("erro do servidor aparece pela mensagem e não-admin é redirecionado", async () => {
  mockApi();
  server.use(
    http.delete("/api/admin/users/:userId/admin", () =>
      HttpResponse.json({ code: "LAST_ADMIN", message: "O Gira precisa de pelo menos um administrador." }, { status: 409 }),
    ),
  );
  renderRoutes(routes, "/admin/users");
  await userEvent.click(await screen.findByRole("button", { name: "Remover administrador Bruno Admin" }));
  await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Confirmar remoção" }));
  expect(await screen.findByText("O Gira precisa de pelo menos um administrador.")).toBeInTheDocument();
});

test("quem não é admin não vê a tela nem chama a API", async () => {
  mockMe(me);
  let called = false;
  server.use(http.get("/api/admin/users/admins", () => ((called = true), HttpResponse.json([]))));
  renderRoutes(routes, "/admin/users");
  expect(await screen.findByText("painel")).toBeInTheDocument();
  expect(called).toBe(false);
});
