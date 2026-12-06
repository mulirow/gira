import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";
import { renderRoutes } from "./helpers";

const resetPassword = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({ authClient: { resetPassword } }));

const NEW_PASSWORD = "nova-senha-bem-longa";

beforeEach(() => {
  resetPassword.mockReset();
  window.history.replaceState(null, "", "/");
});

function renderWithHash(hash: string) {
  window.history.replaceState(null, "", `/reset-password${hash}`);
  return renderRoutes(
    [{ path: "/reset-password", element: <ResetPasswordForm /> }, { path: "*", element: <p>x</p> }],
    "/reset-password",
  );
}

async function submit() {
  await userEvent.type(screen.getByLabelText("Nova senha"), NEW_PASSWORD);
  await userEvent.type(screen.getByLabelText("Confirmar nova senha"), NEW_PASSWORD);
  await userEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));
}

test("lê o token do fragmento e apaga o fragmento da URL e do history.state", async () => {
  renderWithHash("#token=segredo123");

  await waitFor(() => expect(window.location.hash).toBe(""));
  expect(window.location.href).not.toContain("segredo123");
  expect(JSON.stringify(window.history.state)).not.toContain("segredo123");

  resetPassword.mockResolvedValue({ data: {}, error: null });
  await submit();

  expect(resetPassword).toHaveBeenCalledWith({ newPassword: NEW_PASSWORD, token: "segredo123" });
  expect(await screen.findByText("Senha alterada. Entre com a nova senha.")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Ir para o login" })).toHaveAttribute("href", "/login");
  expect(window.localStorage.length + window.sessionStorage.length).toBe(0);
});

test("sem fragmento mostra link inválido", () => {
  renderWithHash("");
  expect(screen.getByRole("alert")).toHaveTextContent("Link inválido ou expirado.");
  expect(screen.getByRole("link", { name: "Pedir um novo link" })).toHaveAttribute("href", "/forgot-password");
});

test("INVALID_TOKEN da API leva ao aviso de link inválido", async () => {
  resetPassword.mockResolvedValue({ data: null, error: { status: 400, code: "INVALID_TOKEN", message: "hostil" } });
  renderWithHash("#token=velho");

  await submit();

  expect(await screen.findByText("Link inválido ou expirado.")).toBeInTheDocument();
  expect(screen.queryByText("hostil")).not.toBeInTheDocument();
});

test("outro erro mantém o formulário com texto genérico", async () => {
  resetPassword.mockResolvedValue({ data: null, error: { status: 500, message: "hostil" } });
  renderWithHash("#token=abc");

  await submit();

  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível concluir o acesso");
  expect(screen.getByLabelText("Nova senha")).toBeInTheDocument();
});

test("valida tamanho e confirmação sem chamar a API", async () => {
  renderWithHash("#token=abc");
  await userEvent.type(screen.getByLabelText("Nova senha"), "curta");
  await userEvent.type(screen.getByLabelText("Confirmar nova senha"), "outra");
  await userEvent.click(screen.getByRole("button", { name: "Salvar nova senha" }));

  expect(await screen.findByText("Use pelo menos 12 caracteres.")).toBeInTheDocument();
  expect(screen.getByText("As senhas não são iguais.")).toBeInTheDocument();
  expect(resetPassword).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Nova senha")).toHaveAttribute("autocomplete", "new-password");
});
