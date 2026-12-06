import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { RequireAuth } from "@/features/auth/require-auth";
import { mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const routes = [
  { path: "/login", element: <p>tela de login</p> },
  { element: <RequireAuth />, children: [{ path: "/dashboard", element: <p>conteúdo</p> }] },
];

test("mostra o carregamento enquanto busca a sessão", () => {
  mockMe();
  renderRoutes(routes, "/dashboard");
  expect(screen.getByRole("status", { name: "Carregando sessão" })).toBeInTheDocument();
});

test("anônimo vai para o login preservando o destino", async () => {
  mockMe(null);
  const { router } = renderRoutes(routes, "/dashboard?x=1");

  expect(await screen.findByText("tela de login")).toBeInTheDocument();
  expect(router.state.location.pathname + router.state.location.search).toBe("/login?next=%2Fdashboard%3Fx%3D1");
});

test("5xx mostra o erro com tentar novamente, sem redirecionar", async () => {
  let calls = 0;
  server.use(
    http.get("/api/me", () => {
      calls += 1;
      return HttpResponse.json({ code: "INTERNAL", message: "erro" }, { status: 500 });
    }),
  );
  const { router } = renderRoutes(routes, "/dashboard");

  expect(await screen.findByText("Não foi possível carregar sua sessão.", {}, { timeout: 4000 })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");

  mockMe();
  await userEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
  expect(await screen.findByText("conteúdo")).toBeInTheDocument();
  expect(calls).toBeGreaterThan(0);
});

test("logado vê o conteúdo", async () => {
  mockMe();
  renderRoutes(routes, "/dashboard");
  expect(await screen.findByText("conteúdo")).toBeInTheDocument();
});
