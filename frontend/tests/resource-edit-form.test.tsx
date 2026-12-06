import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { expect, test } from "vitest";
import { ResourceEditForm } from "@/features/resources/resource-edit-form";
import { renderRoutes } from "./helpers";
import { server } from "./server";

const resource = { resourceId: "sala-1", name: "Sala original", description: "Descrição original" };
const routes = [{ path: "/", element: <ResourceEditForm {...resource} /> }];

async function openEditor() {
  await userEvent.click(screen.getByRole("button", { name: "Editar nome e descrição de Sala original" }));
  return {
    name: screen.getByRole<HTMLInputElement>("textbox", { name: "Nome" }),
    description: screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Descrição" }),
    close: screen.getByRole("button", { name: "Fechar edição de Sala original" }),
  };
}

test("abre com os valores atuais e descarta mudanças ao cancelar ou fechar", async () => {
  let calls = 0;
  server.use(http.patch("/api/resources/:id", () => { calls += 1; return HttpResponse.json({}); }));
  renderRoutes(routes, "/");
  expect(screen.getByRole("heading", { name: resource.name })).toBeInTheDocument();
  expect(screen.getByText(resource.description)).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Nome" })).not.toBeInTheDocument();

  const opened = await openEditor();
  expect(opened.close).toHaveAttribute("aria-expanded", "true");
  expect(opened.name).toHaveValue(resource.name);
  expect(opened.description).toHaveValue(resource.description);
  await userEvent.clear(opened.name);
  await userEvent.type(opened.name, "Alteração temporária");
  await userEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.getByRole("heading", { name: resource.name })).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Nome" })).not.toBeInTheDocument();

  const reopened = await openEditor();
  expect(reopened.name).toHaveValue(resource.name);
  await userEvent.type(reopened.description, " temporária");
  await userEvent.click(reopened.close);
  expect(screen.getByText(resource.description)).toBeInTheDocument();
  expect((await openEditor()).description).toHaveValue(resource.description);
  expect(calls).toBe(0);
});

test("envia só nome e descrição editados para a sala certa", async () => {
  let received: { path: string; body: unknown } | undefined;
  server.use(
    http.patch("/api/resources/:id", async ({ request }) => {
      received = { path: new URL(request.url).pathname, body: await request.json() };
      return HttpResponse.json({});
    }),
  );
  renderRoutes(routes, "/");
  const { name, description } = await openEditor();
  await userEvent.clear(name);
  await userEvent.type(name, "  Sala atualizada  ");
  await userEvent.clear(description);
  await userEvent.type(description, "Descrição atualizada");
  await userEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

  await waitFor(() => expect(received).toBeDefined());
  expect(received).toEqual({
    path: "/api/resources/sala-1",
    body: { name: "Sala atualizada", description: "Descrição atualizada" },
  });
  expect(await screen.findByText("Informações da sala atualizadas.")).toBeInTheDocument();
});

test("nome repetido (409) aparece no campo nome", async () => {
  server.use(http.patch("/api/resources/:id", () => HttpResponse.json({ code: "RESOURCE_NAME_TAKEN", message: "x" }, { status: 409 })));
  renderRoutes(routes, "/");
  await openEditor();
  await userEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

  const field = await screen.findByRole("textbox", { name: "Nome" });
  await waitFor(() => expect(field).toBeInvalid());
  expect(field).toHaveAccessibleDescription("Já existe uma sala com esse nome nesta coordenação.");
});
