import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, test, vi } from "vitest";
import { routes } from "@/app/router";
import { mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

vi.mock("@/features/auth/auth-client", () => ({ authClient: { signIn: { social: vi.fn() }, signOut: vi.fn() } }));

test("/ redireciona para o painel", async () => {
  mockMe();
  const { router } = renderRoutes(routes, "/");
  expect(await screen.findByRole("heading", { name: "Olá, Maria" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
});

test("rota desconhecida mostra a página 404", async () => {
  renderRoutes(routes, "/nada-aqui");
  expect(await screen.findByRole("heading", { name: "Página não encontrada" })).toBeInTheDocument();
});

test("logado em /login vai para o destino seguro", async () => {
  mockMe();
  const { router } = renderRoutes(routes, "/login?next=%2F%2Fx.com");
  expect(await screen.findByRole("heading", { name: "Olá, Maria" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
});

test("mostra o login com alerta fixo para ?error=", async () => {
  mockMe(null);
  renderRoutes(routes, "/login?error=qualquer-coisa");
  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível concluir o acesso");
  expect(screen.queryByText(/qualquer-coisa/)).not.toBeInTheDocument();
});

test("401 em outra chamada leva ao login preservando o destino e sem tokens em storage", async () => {
  let authenticated = true;
  server.use(
    http.get("/api/me", () =>
      authenticated
        ? HttpResponse.json({ id: "u1", name: "Maria Souza", email: "m@example.test", image: null, isAdmin: false, managedCoordinationIds: [] })
        : HttpResponse.json({ code: "UNAUTHORIZED", message: "x" }, { status: 401 }),
    ),
  );
  const { router, queryClient } = renderRoutes(routes, "/dashboard?x=1");
  await screen.findByRole("heading", { name: "Olá, Maria" });
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);

  authenticated = false;
  await queryClient.fetchQuery({
    queryKey: ["other"],
    queryFn: async () => {
      const { ApiError } = await import("@/api/client");
      throw new ApiError(401, "UNAUTHORIZED", "x");
    },
  }).catch(() => undefined);

  expect(await screen.findByRole("heading", { name: "Entrar no Gira" })).toBeInTheDocument();
  expect(router.state.location.search).toBe("?next=%2Fdashboard%3Fx%3D1");
  expect(queryClient.getQueryData(["other"])).toBeUndefined();
});

test("403 em uma query invalida a sessão e refaz GET /api/me", async () => {
  let meCalls = 0;
  server.use(
    http.get("/api/me", () => {
      meCalls += 1;
      return HttpResponse.json({ id: "u1", name: "Maria Souza", email: "m@example.test", image: null, isAdmin: false, managedCoordinationIds: [] });
    }),
    http.get("/api/resources/managed", () => HttpResponse.json({ code: "FORBIDDEN", message: "x" }, { status: 403 })),
  );
  const { queryClient } = renderRoutes(routes, "/dashboard");
  await screen.findByRole("heading", { name: "Olá, Maria" });
  const before = meCalls;
  let managedCalls = 0;
  server.use(http.get("/api/resources/managed", () => { managedCalls += 1; return HttpResponse.json({ code: "FORBIDDEN", message: "x" }, { status: 403 }); }));

  const { client } = await import("@/api/client");
  await queryClient.fetchQuery({ queryKey: ["resources", "managed"], queryFn: () => client.GET("/api/resources/managed") }).catch(() => undefined);

  await vi.waitFor(() => expect(meCalls).toBeGreaterThan(before));
  expect(managedCalls).toBe(1);
});
