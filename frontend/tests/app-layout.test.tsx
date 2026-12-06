import { screen } from "@testing-library/react";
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
