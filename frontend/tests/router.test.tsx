import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, test, vi } from "vitest";
import { routes } from "@/app/router";
import { mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

beforeEach(() => {
  server.use(http.get("/api/bookings/mine", () => HttpResponse.json([])));
});

vi.mock("@/features/auth/auth-client", () => ({
  authClient: { signIn: { social: vi.fn(), email: vi.fn() }, signUp: { email: vi.fn() }, signOut: vi.fn() },
}));

test("/ redireciona para o painel", async () => {
  mockMe();
  const { router } = renderRoutes(routes, "/");
  expect(await screen.findByRole("heading", { name: "Minhas solicitações" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
});

test("rota desconhecida mostra a página 404", async () => {
  renderRoutes(routes, "/nada-aqui");
  expect(await screen.findByRole("heading", { name: "Página não encontrada" })).toBeInTheDocument();
});

test("logado em /login vai para o destino seguro", async () => {
  mockMe();
  const { router } = renderRoutes(routes, "/login?next=%2F%2Fx.com");
  expect(await screen.findByRole("heading", { name: "Minhas solicitações" })).toBeInTheDocument();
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
  await screen.findByRole("heading", { name: "Minhas solicitações" });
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
  await screen.findByRole("heading", { name: "Minhas solicitações" });
  const before = meCalls;
  let managedCalls = 0;
  server.use(http.get("/api/resources/managed", () => { managedCalls += 1; return HttpResponse.json({ code: "FORBIDDEN", message: "x" }, { status: 403 }); }));

  const { client } = await import("@/api/client");
  await queryClient.fetchQuery({ queryKey: ["resources", "managed"], queryFn: () => client.GET("/api/resources/managed") }).catch(() => undefined);

  await vi.waitFor(() => expect(meCalls).toBeGreaterThan(before));
  expect(managedCalls).toBe(1);
});

test("/review sem papel de gestor volta ao painel, sem chamar /api/bookings/review", async () => {
  mockMe();
  let reviewCalls = 0;
  server.use(http.get("/api/bookings/review", () => { reviewCalls += 1; return HttpResponse.json([]); }));
  const { router } = renderRoutes(routes, "/review");
  expect(await screen.findByRole("heading", { name: "Minhas solicitações" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(reviewCalls).toBe(0);
});

test("/review e /bookings abrem para quem tem acesso", async () => {
  mockMe({ id: "u1", name: "Maria Souza", email: "m@example.test", image: null, isAdmin: false, managedCoordinationIds: ["c1"] });
  server.use(
    http.get("/api/bookings/review", () => HttpResponse.json([])),
    http.get("/api/resources", () => HttpResponse.json({ coordinations: [], resources: [] })),
  );
  const first = renderRoutes(routes, "/review");
  expect(await screen.findByRole("heading", { name: "Solicitações de reserva" })).toBeInTheDocument();
  first.unmount();
  renderRoutes(routes, "/bookings");
  expect(await screen.findByRole("heading", { name: "Solicitar reserva" })).toBeInTheDocument();
});

test("/admin/users só abre para admin; outros voltam ao painel sem chamar a API", async () => {
  mockMe();
  let calls = 0;
  server.use(http.get("/api/admin/users/admins", () => { calls += 1; return HttpResponse.json([]); }));
  const first = renderRoutes(routes, "/admin/users");
  expect(await screen.findByRole("heading", { name: "Minhas solicitações" })).toBeInTheDocument();
  expect(first.router.state.location.pathname).toBe("/dashboard");
  expect(calls).toBe(0);
  first.unmount();

  mockMe({ id: "u1", name: "Maria Souza", email: "m@example.test", image: null, isAdmin: true, managedCoordinationIds: [] });
  renderRoutes(routes, "/admin/users");
  expect(await screen.findByRole("heading", { name: "Administradores", level: 1 })).toBeInTheDocument();
});

test.each([
  ["/signup", "Criar conta"],
  ["/forgot-password", "Esqueci a senha"],
  ["/reset-password", "Nova senha"],
])("sem sessão %s abre a tela pública", async (path, title) => {
  mockMe(null);
  const { router } = renderRoutes(routes, path);
  expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(path);
});

test.each(["/signup", "/forgot-password"])("com sessão %s vai para o painel", async (path) => {
  mockMe();
  const { router } = renderRoutes(routes, path);
  expect(await screen.findByRole("heading", { name: "Minhas solicitações" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
});

test("com sessão /reset-password continua abrindo", async () => {
  mockMe();
  const { router } = renderRoutes(routes, "/reset-password");
  expect(await screen.findByRole("heading", { level: 1, name: "Nova senha" })).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/reset-password");
});
