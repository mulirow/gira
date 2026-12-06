import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { renderRoutes } from "./helpers";

const requestPasswordReset = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({ authClient: { requestPasswordReset } }));

const SENT = "Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha. Ele vale 30 minutos.";

beforeEach(() => requestPasswordReset.mockReset());

async function submit(email: string) {
  renderRoutes([{ path: "/forgot-password", element: <ForgotPasswordForm /> }], "/forgot-password");
  await userEvent.type(screen.getByLabelText("E-mail"), email);
  await userEvent.click(screen.getByRole("button", { name: "Enviar link" }));
}

test.each(["existe@ufpe.br", "nao-existe@gmail.com"])("mostra a mesma mensagem para %s", async (email) => {
  requestPasswordReset.mockResolvedValue({ data: {}, error: null });
  await submit(email);

  expect(await screen.findByRole("alert")).toHaveTextContent(SENT);
  expect(requestPasswordReset).toHaveBeenCalledWith({ email });
});

test("e-mail inválido não chama a API", async () => {
  await submit("isso");
  expect(await screen.findByText("Informe um e-mail válido.")).toBeInTheDocument();
  expect(requestPasswordReset).not.toHaveBeenCalled();
});

test("429 mostra texto fixo", async () => {
  requestPasswordReset.mockResolvedValue({ data: null, error: { status: 429, message: "hostil" } });
  await submit("a@ufpe.br");

  expect(await screen.findByRole("alert")).toHaveTextContent("Muitas tentativas. Aguarde alguns minutos");
  expect(screen.queryByText("hostil")).not.toBeInTheDocument();
});
