import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LoginForm } from "@/features/auth/login-form";

const signInSocial = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({ authClient: { signIn: { social: signInSocial } } }));

const button = () => screen.getByRole("button", { name: "Continuar com Google" });

beforeEach(() => {
  signInSocial.mockReset();
});

test.each([
  ["/bookings?result=submitted", "/bookings?result=submitted"],
  ["//example.invalid", "/dashboard"],
  ["https://example.invalid", "/dashboard"],
  [null, "/dashboard"],
])("inicia o OAuth com destino permitido para %s", async (next, expected) => {
  signInSocial.mockResolvedValue({ error: null });
  render(<LoginForm next={next} />);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();

  await userEvent.click(button());

  expect(signInSocial).toHaveBeenCalledWith({
    provider: "google",
    callbackURL: window.location.origin + expected,
    errorCallbackURL: `${window.location.origin}/login?error=unauthorized_email`,
  });
  expect(screen.getByRole("button", { name: "Conectando ao Google..." })).toBeDisabled();
});

test("mostra o alerta do erro conhecido recebido na URL", () => {
  render(<LoginForm errorCode="unauthorized_email" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Entre com uma conta institucional verificada");
});

test("código de erro arbitrário não é renderizado", () => {
  render(<LoginForm errorCode="<b>hack</b> texto-livre" />);
  expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível concluir o acesso");
  expect(screen.queryByText(/texto-livre/)).not.toBeInTheDocument();
});

test("troca o alerta pela resposta do provedor e libera o botão", async () => {
  signInSocial.mockResolvedValue({ error: { message: "Acesso negado" } });
  render(<LoginForm errorCode="unauthorized_email" />);

  await userEvent.click(button());

  expect(await screen.findByRole("alert")).toHaveTextContent("Use uma conta institucional verificada");
  expect(button()).toBeEnabled();
});

test("oferece nova tentativa quando não consegue iniciar o acesso", async () => {
  signInSocial.mockImplementation(() => {
    throw new Error("Servidor indisponível");
  });
  render(<LoginForm />);

  await userEvent.click(button());

  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível iniciar o acesso");
  expect(button()).toBeEnabled();
});
