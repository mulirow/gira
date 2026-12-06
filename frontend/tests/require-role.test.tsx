import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { RequireRole } from "@/features/auth/require-role";
import { me, mockMe, renderRoutes } from "./helpers";
import { server } from "./server";

const routes = [
  { path: "/dashboard", element: <p>painel</p> },
  { element: <RequireRole role="admin" />, children: [{ path: "/admin", element: <p>área admin</p> }] },
  { element: <RequireRole role="manager" />, children: [{ path: "/manage", element: <p>área gestor</p> }] },
];

test.each([
  ["admin", "/admin", { ...me, isAdmin: true }, "área admin"],
  ["manager", "/manage", { ...me, managedCoordinationIds: ["c1"] }, "área gestor"],
])("%s com o papel vê o conteúdo", async (_role, path, user, text) => {
  mockMe(user);
  renderRoutes(routes, path);
  expect(await screen.findByText(text)).toBeInTheDocument();
});

test.each([
  ["/admin", "área admin", { ...me, managedCoordinationIds: ["c1"] }],
  ["/manage", "área gestor", { ...me, isAdmin: true }],
])("sem o papel em %s redireciona para o painel", async (path, text, user) => {
  mockMe(user);
  const { router } = renderRoutes(routes, path);
  expect(await screen.findByText("painel")).toBeInTheDocument();
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(screen.queryByText(text)).not.toBeInTheDocument();
});

test("não mostra conteúdo restrito enquanto a sessão carrega", async () => {
  server.use(
    http.get("/api/me", async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return HttpResponse.json({ ...me, isAdmin: true });
    }),
  );
  renderRoutes(routes, "/admin");
  expect(screen.getByRole("status", { name: "Carregando" })).toBeInTheDocument();
  expect(screen.queryByText("área admin")).not.toBeInTheDocument();
  expect(await screen.findByText("área admin")).toBeInTheDocument();
});
