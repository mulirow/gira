import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LoginForm } from "@/features/auth/login-form";
import { renderRoutes } from "./helpers";

const signInSocial = vi.hoisted(() => vi.fn());
const signInEmail = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({
  authClient: { signIn: { social: signInSocial, email: signInEmail } },
}));

type Props = Parameters<typeof LoginForm>[0];

function render(props: Props = {}) {
  return renderRoutes(
    [
      { path: "/login", element: <LoginForm {...props} /> },
      { path: "*", element: <p>destino</p> },
    ],
    "/login",
  );
}

const button = () => screen.getByRole("button", { name: "Continuar com Google" });

beforeEach(() => {
  signInSocial.mockReset();
  signInEmail.mockReset();
});

test.each([
  ["/bookings?result=submitted", "/bookings?result=submitted"],
  ["//example.invalid", "/dashboard"],
  ["https://example.invalid", "/dashboard"],
  [null, "/dashboard"],
])("inicia o OAuth com destino permitido para %s", async (next, expected) => {
  signInSocial.mockResolvedValue({ error: null });
  render({ next });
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
  render({ errorCode: "unauthorized_email" });
  expect(screen.getByRole("alert")).toHaveTextContent("Entre com uma conta institucional verificada");
});

test("código de erro arbitrário não é renderizado", () => {
  render({ errorCode: "<img src=x onerror=alert(1)> texto-livre" });
  expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível concluir o acesso");
  expect(screen.queryByText(/texto-livre/)).not.toBeInTheDocument();
});

test("troca o alerta pela resposta do provedor e libera o botão", async () => {
  signInSocial.mockResolvedValue({ error: { message: "Acesso negado" } });
  render({ errorCode: "unauthorized_email" });

  await userEvent.click(button());

  expect(await screen.findByRole("alert")).toHaveTextContent("Use uma conta institucional verificada");
  expect(button()).toBeEnabled();
});

test("oferece nova tentativa quando não consegue iniciar o acesso", async () => {
  signInSocial.mockImplementation(() => {
    throw new Error("Servidor indisponível");
  });
  render();

  await userEvent.click(button());

  expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível iniciar o acesso");
  expect(button()).toBeEnabled();
});

async function fillAndSubmit(email = "ana@ufpe.br", password = "senha-correta-123") {
  await userEvent.type(screen.getByLabelText("E-mail"), email);
  await userEvent.type(screen.getByLabelText("Senha"), password);
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
}

test("entra com e-mail e senha, limpa o cache e vai para o destino", async () => {
  signInEmail.mockResolvedValue({ data: {}, error: null });
  const { router, queryClient } = renderRoutes(
    [
      { path: "/login", element: <LoginForm next="/bookings?x=1" /> },
      { path: "*", element: <p>destino</p> },
    ],
    "/login",
  );
  queryClient.setQueryData(["admin", "x"], { email: "outro@ufpe.br" });

  await fillAndSubmit();

  await waitFor(() => expect(router.state.location.pathname).toBe("/bookings"));
  expect(signInEmail).toHaveBeenCalledWith({
    email: "ana@ufpe.br",
    password: "senha-correta-123",
    callbackURL: "/login?verified=1",
  });
  expect(queryClient.getQueryData(["admin", "x"])).toBeUndefined();
});

test.each(["//evil.test", "https://evil.test"])("login por senha com next=%s vai para /dashboard", async (next) => {
  signInEmail.mockResolvedValue({ data: {}, error: null });
  const { router } = render({ next });

  await fillAndSubmit();

  await waitFor(() => expect(router.state.location.pathname).toBe("/dashboard"));
});

test.each([
  [{ status: 401, code: "INVALID_EMAIL_OR_PASSWORD", message: "conta não encontrada <b>x</b>" }, "E-mail ou senha incorretos."],
  [{ status: 403, code: "EMAIL_NOT_VERIFIED", message: "x" }, "Confirme seu e-mail antes de entrar. Enviamos um novo link."],
  [{ status: 429, message: "x" }, "Muitas tentativas. Aguarde alguns minutos e tente de novo."],
  [{ status: 500, message: "segredo do servidor" }, "Não foi possível concluir o acesso. Tente novamente."],
])("erro %j mostra texto fixo", async (error, text) => {
  signInEmail.mockResolvedValue({ data: null, error });
  render();

  await fillAndSubmit();

  expect(await screen.findByRole("alert")).toHaveTextContent(text);
  expect(screen.queryByText(/segredo|conta não encontrada/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
});

test("valida campos vazios sem chamar a API e foca o primeiro erro", async () => {
  render();
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }));

  expect(await screen.findByText("Informe seu e-mail.")).toBeInTheDocument();
  expect(screen.getByLabelText("E-mail")).toHaveFocus();
  expect(screen.getByLabelText("E-mail")).toHaveAccessibleDescription("Informe seu e-mail.");
  expect(signInEmail).not.toHaveBeenCalled();
});

test("campos com autoComplete correto e sem maxLength na senha", () => {
  render();
  expect(screen.getByLabelText("E-mail")).toHaveAttribute("autocomplete", "email");
  expect(screen.getByLabelText("E-mail")).toHaveAttribute("inputmode", "email");
  expect(screen.getByLabelText("Senha")).toHaveAttribute("autocomplete", "current-password");
  expect(screen.getByLabelText("Senha")).not.toHaveAttribute("maxlength");
});

test("mostra e oculta a senha", async () => {
  render();
  await userEvent.click(screen.getByRole("button", { name: "Mostrar senha" }));
  expect(screen.getByLabelText("Senha")).toHaveAttribute("type", "text");
  await userEvent.click(screen.getByRole("button", { name: "Ocultar senha" }));
  expect(screen.getByLabelText("Senha")).toHaveAttribute("type", "password");
});

test("verified=1 mostra a confirmação, mas não junto de error", () => {
  const { unmount } = render({ verified: true });
  expect(screen.getByRole("alert")).toHaveTextContent("E-mail confirmado. Entre com sua senha.");
  unmount();
  render({ verified: true, errorCode: "INVALID_TOKEN" });
  expect(screen.getByRole("alert")).toHaveTextContent("Link inválido ou expirado. Entre para receber um novo.");
  expect(screen.queryByText(/E-mail confirmado/)).not.toBeInTheDocument();
});

test("tem links para criar conta e recuperar a senha", () => {
  render();
  expect(screen.getByRole("link", { name: "Esqueci a senha" })).toHaveAttribute("href", "/forgot-password");
  expect(screen.getByRole("link", { name: "Criar conta" })).toHaveAttribute("href", "/signup");
});
