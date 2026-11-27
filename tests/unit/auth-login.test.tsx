// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import LoginPage from "@/app/login/page";
import LoginForm from "@/components/login-form";

const signInSocial = vi.hoisted(() => vi.fn());

vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signIn: { social: signInSocial } }),
}));

beforeEach(() => {
  signInSocial.mockReset();
  window.history.replaceState(null, "", "/login");
});

afterEach(cleanup);

test("a página apresenta o login institucional e o erro recebido na URL", async () => {
  const page = await LoginPage({ searchParams: Promise.resolve({ error: "unauthorized_email" }) });
  render(page);

  expect(screen.getByRole("heading", { name: "Entrar no Gira" })).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toContain("Entre com uma conta institucional verificada");
  expect(screen.getByRole("button", { name: "Continuar com Google" })).toBeTruthy();
});

test.each([
  ["/bookings?result=submitted", "/bookings?result=submitted"],
  ["//example.invalid", "/dashboard"],
  ["https://example.invalid", "/dashboard"],
  ["", "/dashboard"],
])("inicia o OAuth e usa o destino permitido para %s", async (value, expected) => {
  if (value) window.history.replaceState(null, "", `/login?next=${encodeURIComponent(value)}`);
  signInSocial.mockResolvedValue({ error: null });
  render(<LoginForm hasAuthError={false} />);
  expect(screen.queryByRole("alert")).toBeNull();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Continuar com Google" })));

  expect(signInSocial).toHaveBeenCalledWith({
    provider: "google",
    callbackURL: expected,
    errorCallbackURL: "/login?error=unauthorized_email",
    additionalParams: { hd: "ufpe.br" },
  });
  expect(screen.getByRole("button", { name: "Conectando ao Google..." })).toHaveProperty("disabled", true);
});

test("troca o alerta pela resposta do provedor e libera o botão para outra tentativa", async () => {
  signInSocial.mockResolvedValue({ error: { message: "Acesso negado" } });
  render(<LoginForm hasAuthError />);

  fireEvent.click(screen.getByRole("button", { name: "Continuar com Google" }));

  expect(screen.getByRole("button", { name: "Conectando ao Google..." })).toHaveProperty("disabled", true);
  expect((await screen.findByRole("alert")).textContent).toContain("Use uma conta institucional verificada");
  expect(screen.getByRole("button", { name: "Continuar com Google" })).toHaveProperty("disabled", false);
});

test("oferece nova tentativa quando não consegue iniciar o acesso", async () => {
  signInSocial.mockRejectedValue(new Error("Servidor indisponível"));
  render(<LoginForm hasAuthError={false} />);

  fireEvent.click(screen.getByRole("button", { name: "Continuar com Google" }));

  expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível iniciar o acesso");
  expect(screen.getByRole("button", { name: "Continuar com Google" })).toHaveProperty("disabled", false);
});
