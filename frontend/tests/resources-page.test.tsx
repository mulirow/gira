import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { ResourcesPage } from "@/pages/resources-page";
import { renderRoutes } from "./helpers";
import { server } from "./server";

const coordinations = [
  { id: "c1", name: "Coordenação A" },
  { id: "c2", name: "Coordenação B" },
];
const resources = [
  { id: "r1", coordinationId: "c1", coordinationName: "Coordenação A", name: "Sala 1", description: "Linha 1\nLinha 2", operationalStatus: "AVAILABLE" },
  { id: "r2", coordinationId: "c1", coordinationName: "Coordenação A", name: "Sala 2", description: "Sem ar", operationalStatus: "IN_MAINTENANCE" },
  { id: "r3", coordinationId: "c2", coordinationName: "Coordenação B", name: "Lab", description: "Quebrado", operationalStatus: "BROKEN" },
];

function mockCatalog(data = { coordinations, resources }) {
  const queries: string[] = [];
  server.use(
    http.get("/api/resources", ({ request }) => {
      const url = new URL(request.url);
      queries.push(url.search);
      const { coordinationId, operationalStatus } = Object.fromEntries(url.searchParams);
      return HttpResponse.json({
        coordinations: data.coordinations,
        resources: data.resources.filter(
          (r) => (!coordinationId || r.coordinationId === coordinationId) && (!operationalStatus || r.operationalStatus === operationalStatus),
        ),
      });
    }),
  );
  return queries;
}

const routes = [{ path: "/resources", element: <ResourcesPage /> }];

test("agrupa por coordenação com contagem, badge e aviso de indisponível", async () => {
  mockCatalog();
  renderRoutes(routes, "/resources");

  const groupA = await screen.findByRole("region", { name: /Coordenação A/ });
  expect(within(groupA).getByText("2 salas")).toBeInTheDocument();
  expect(within(groupA).getByText("Disponível")).toBeInTheDocument();
  expect(within(groupA).getByText("Novas reservas bloqueadas enquanto a sala estiver em manutenção.")).toBeInTheDocument();
  const groupB = screen.getByRole("region", { name: /Coordenação B/ });
  expect(within(groupB).getByText("1 sala")).toBeInTheDocument();
  expect(within(groupB).getByText("Novas reservas bloqueadas enquanto a sala estiver quebrada.")).toBeInTheDocument();
});

test("filtros mudam a URL e a lista; voltar restaura", async () => {
  const queries = mockCatalog();
  const { router } = renderRoutes(routes, "/resources");
  await screen.findByText("Sala 1");

  await userEvent.selectOptions(screen.getByLabelText("Coordenação"), "c2");
  await waitFor(() => expect(screen.queryByText("Sala 1")).not.toBeInTheDocument());
  expect(screen.getByText("Lab")).toBeInTheDocument();
  expect(router.state.location.search).toBe("?coordinationId=c2");
  expect(queries).toContain("?coordinationId=c2");

  await userEvent.selectOptions(screen.getByLabelText("Condição operacional"), "BROKEN");
  expect(router.state.location.search).toBe("?coordinationId=c2&operationalStatus=BROKEN");

  await router.navigate(-1);
  await waitFor(() => expect(router.state.location.search).toBe("?coordinationId=c2"));
  await waitFor(() => expect(screen.getByLabelText("Condição operacional")).toHaveValue("all"));
});

test.each(["/resources?operationalStatus=xx", "/resources?coordinationId=..", "/resources?coordinationId=../x&operationalStatus=%3Cb%3E"])(
  "valor inválido na URL (%s) é ignorado e não vai ao backend",
  async (path) => {
    const queries = mockCatalog();
    renderRoutes(routes, path);
    await screen.findByText("Sala 1");
    expect(queries).toEqual([""]);
    expect(screen.getByLabelText("Coordenação")).toHaveValue("all");
  },
);

test("coordenação desconhecida na URL volta para todas", async () => {
  mockCatalog();
  const { router } = renderRoutes(routes, "/resources?coordinationId=zzz");
  await waitFor(() => expect(router.state.location.search).toBe(""));
  expect(await screen.findByText("Sala 1")).toBeInTheDocument();
});

test("vazio sem salas cadastradas", async () => {
  mockCatalog({ coordinations: [], resources: [] });
  renderRoutes(routes, "/resources");
  expect(await screen.findByText("Nenhuma sala cadastrada por enquanto")).toBeInTheDocument();
});

test("vazio de filtro tem botão para limpar", async () => {
  mockCatalog({ coordinations, resources: resources.filter((r) => r.operationalStatus !== "BROKEN") });
  const { router } = renderRoutes(routes, "/resources?operationalStatus=BROKEN");
  expect(await screen.findByText("Nenhuma sala encontrada")).toBeInTheDocument();

  await userEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(await screen.findByText("Sala 1")).toBeInTheDocument();
  expect(router.state.location.search).toBe("");
});

test("5xx mostra o erro com tentar novamente", async () => {
  server.use(http.get("/api/resources", () => HttpResponse.json({ code: "INTERNAL", message: "x" }, { status: 500 })));
  renderRoutes(routes, "/resources");
  expect(await screen.findByText("Não foi possível carregar as salas.", {}, { timeout: 4000 })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Tentar novamente" })).toBeInTheDocument();
});

test("nome e descrição são texto puro", async () => {
  const evil = "<img src=x onerror=alert(1)>";
  mockCatalog({ coordinations, resources: [{ ...resources[0]!, name: evil, description: evil }] });
  const { container } = renderRoutes(routes, "/resources");
  expect(await screen.findByRole("heading", { name: evil })).toBeInTheDocument();
  expect(container.querySelector("img")).toBeNull();
});
