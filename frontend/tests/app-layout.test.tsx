import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { AppLayout } from "@/components/app-layout";
import { me, mockMe, renderRoutes } from "./helpers";

vi.mock("@/features/auth/auth-client", () => ({ authClient: { signOut: vi.fn() } }));

const routes = [{ element: <AppLayout />, children: [{ path: "/dashboard", element: <p>painel</p> }] }];

test("menu do usuário mostra nome, e-mail e Sair, acessível por teclado", async () => {
  mockMe();
  renderRoutes(routes, "/dashboard");
  expect(await screen.findByRole("link", { name: "Painel" })).toBeInTheDocument();

  const trigger = screen.getByRole("button", { name: "Menu do usuário" });
  trigger.focus();
  await userEvent.keyboard("{Enter}");

  expect(await screen.findByText(me.name)).toBeInTheDocument();
  expect(screen.getByText(me.email)).toBeInTheDocument();
  expect(screen.getByRole("menuitem", { name: "Sair" })).toBeInTheDocument();
});

test("usa a inicial quando não há foto", async () => {
  mockMe();
  renderRoutes(routes, "/dashboard");
  expect(await screen.findByText("M")).toBeInTheDocument();
});

const manager = { ...me, managedCoordinationIds: ["c1"] };
const admin = { ...me, isAdmin: true };

test.each([
  ["usuário comum", me, ["Painel", "Salas", "Reservas"], ["Gerenciar salas", "Analisar solicitações", "Coordenações", "Administradores"]],
  ["gestor", manager, ["Painel", "Salas", "Reservas", "Analisar solicitações", "Gerenciar salas"], ["Coordenações", "Administradores"]],
  ["admin", admin, ["Painel", "Salas", "Reservas", "Coordenações", "Administradores"], ["Gerenciar salas", "Analisar solicitações"]],
])("links de navegação para %s", async (_name, user, shown, hidden) => {
  mockMe(user);
  renderRoutes(routes, "/dashboard");
  await screen.findByRole("link", { name: "Painel" });
  for (const label of shown) expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
  for (const label of hidden) expect(screen.queryByRole("link", { name: label })).not.toBeInTheDocument();
});

test("menu do celular abre por teclado, lista os links e fecha ao navegar", async () => {
  mockMe(admin);
  renderRoutes(
    [{ element: <AppLayout />, children: [{ path: "/dashboard", element: <p>painel</p> }, { path: "/resources", element: <p>salas</p> }] }],
    "/dashboard",
  );
  const trigger = await screen.findByRole("button", { name: "Menu" });
  trigger.focus();
  await userEvent.keyboard("{Enter}");

  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("link", { name: "Salas" }));

  expect(await screen.findByText("salas")).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
