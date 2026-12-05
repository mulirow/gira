// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ResourceEditForm from "@/app/(protected)/resources/manage/resource-edit-form";

const { updateResourceDetails } = vi.hoisted(() => ({
  updateResourceDetails: vi.fn<(data: FormData) => Promise<void>>(),
}));

vi.mock("@/app/(protected)/resources/actions", () => ({ updateResourceDetails }));

beforeEach(() => {
  updateResourceDetails.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

const resource = { resourceId: "sala-1", name: "Sala original", description: "Descrição original" };

function openEditor() {
  fireEvent.click(screen.getByRole("button", { name: "Editar nome e descrição de Sala original" }));
  return {
    name: screen.getByRole<HTMLInputElement>("textbox", { name: "Nome" }),
    description: screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Descrição" }),
    close: screen.getByRole("button", { name: "Fechar edição de Sala original" }),
  };
}

test("abre com os valores atuais e descarta mudanças ao cancelar ou fechar", () => {
  render(<ResourceEditForm {...resource} />);
  expect(screen.getByRole("heading", { name: resource.name })).toBeTruthy();
  expect(screen.getByRole("paragraph").textContent).toBe(resource.description);
  expect(screen.queryByRole("textbox", { name: "Nome" })).toBeNull();

  const opened = openEditor();
  expect(opened.close.getAttribute("aria-expanded")).toBe("true");
  expect(opened.name.value).toBe(resource.name);
  expect(opened.description.value).toBe(resource.description);
  fireEvent.change(opened.name, { target: { value: "Alteração temporária" } });
  fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
  expect(screen.getByRole("heading", { name: resource.name })).toBeTruthy();
  expect(screen.queryByRole("textbox", { name: "Nome" })).toBeNull();

  const reopened = openEditor();
  expect(reopened.name.value).toBe(resource.name);
  fireEvent.change(reopened.description, { target: { value: "Outra descrição temporária" } });
  fireEvent.click(reopened.close);
  expect(screen.getByRole("paragraph").textContent).toBe(resource.description);
  expect(openEditor().description.value).toBe(resource.description);
  expect(updateResourceDetails).not.toHaveBeenCalled();
});

test("envia o identificador da sala e os dados editados", async () => {
  render(<ResourceEditForm {...resource} />);
  const { name, description } = openEditor();
  fireEvent.change(name, { target: { value: "Sala atualizada" } });
  fireEvent.change(description, { target: { value: "Descrição atualizada" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));

  await waitFor(() => expect(updateResourceDetails).toHaveBeenCalledOnce());
  const [data] = updateResourceDetails.mock.calls[0];
  expect(Object.fromEntries(data.entries())).toEqual({
    resourceId: resource.resourceId,
    name: "Sala atualizada",
    description: "Descrição atualizada",
  });
});
