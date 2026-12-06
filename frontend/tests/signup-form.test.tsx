import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SignupForm } from "@/features/auth/signup-form";
import { renderRoutes } from "./helpers";

const signUpEmail = vi.hoisted(() => vi.fn());
const sendVerificationEmail = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({
  authClient: { signUp: { email: signUpEmail }, sendVerificationEmail },
}));

const PASSWORD = "senha-bem-longa-1";

beforeEach(() => {
  signUpEmail.mockReset();
  sendVerificationEmail.mockReset();
});
afterEach(() => vi.useRealTimers());

function renderForm() {
  return renderRoutes([{ path: "/signup", element: <SignupForm /> }, { path: "*", element: <p>x</p> }], "/signup");
}

async function fill(email = "ana@ufpe.br", confirm = PASSWORD) {
  await userEvent.type(screen.getByLabelText("Nome"), "Ana Silva");
  await userEvent.type(screen.getByLabelText("E-mail institucional"), email);
  await userEvent.type(screen.getByLabelText("Senha", { selector: "input" }), PASSWORD);
  await userEvent.type(screen.getByLabelText("Confirmar senha"), confirm);
  await userEvent.click(screen.getByRole("button", { name: "Criar conta" }));
}

test("campos com autoComplete certo e sem maxLength", () => {
  renderForm();
  expect(screen.getByLabelText("E-mail institucional")).toHaveAttribute("inputmode", "email");
  for (const label of ["Senha", "Confirmar senha"]) {
    const input = screen.getByLabelText(label, { selector: "input" });
    expect(input).toHaveAttribute("autocomplete", "new-password");
    expect(input).not.toHaveAttribute("maxlength");
  }
});

test("valida domínio, tamanho e confirmação sem chamar a API", async () => {
  renderForm();
  await fill("ana@gmail.com", "outra-senha-longa");

  expect(await screen.findByText("Use um e-mail @ufpe.br ou @cin.ufpe.br.")).toBeInTheDocument();
  expect(screen.getByText("As senhas não são iguais.")).toBeInTheDocument();
  expect(screen.getByLabelText("E-mail institucional")).toHaveFocus();
  expect(signUpEmail).not.toHaveBeenCalled();
});

test("envia com callbackURL fixo e mostra a tela de verificação", async () => {
  signUpEmail.mockResolvedValue({ data: {}, error: null });
  renderForm();

  await fill();

  expect(await screen.findByText(/enviamos um link de confirmação para ana@ufpe.br\. Ele vale 1 hora/)).toBeInTheDocument();
  expect(signUpEmail).toHaveBeenCalledWith({
    name: "Ana Silva",
    email: "ana@ufpe.br",
    password: PASSWORD,
    callbackURL: "/login?verified=1",
  });
});

test("qualquer erro fora 400/429 mostra a mesma tela (sem revelar conta existente)", async () => {
  signUpEmail.mockResolvedValue({ data: null, error: { status: 422, code: "USER_ALREADY_EXISTS", message: "já cadastrado" } });
  renderForm();

  await fill();

  expect(await screen.findByRole("heading", { name: "Verifique seu e-mail" })).toBeInTheDocument();
  expect(screen.queryByText(/já cadastrado|já existe/i)).not.toBeInTheDocument();
});

test("429 mostra texto fixo e 400 erro genérico de campos", async () => {
  signUpEmail.mockResolvedValueOnce({ data: null, error: { status: 429, message: "hostil" } });
  renderForm();
  await fill();
  expect(await screen.findByRole("alert")).toHaveTextContent("Muitas tentativas. Aguarde alguns minutos");
  expect(screen.queryByText("hostil")).not.toBeInTheDocument();

  signUpEmail.mockResolvedValueOnce({ data: null, error: { status: 400, message: "hostil" } });
  await userEvent.click(screen.getByRole("button", { name: "Criar conta" }));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Confira os dados"));
});

test("reenvio: uma vez por 60 s, depois libera", async () => {
  signUpEmail.mockResolvedValue({ data: {}, error: null });
  sendVerificationEmail.mockResolvedValue({ data: {}, error: null });
  renderForm();
  await fill();
  vi.useFakeTimers({ shouldAdvanceTime: true });

  await userEvent.click(await screen.findByRole("button", { name: "Reenviar link" }));

  expect(sendVerificationEmail).toHaveBeenCalledWith({ email: "ana@ufpe.br", callbackURL: "/login?verified=1" });
  const waiting = await screen.findByRole("button", { name: /Reenviar link \(\d+ s\)/ });
  expect(waiting).toBeDisabled();

  await act(async () => {
    await vi.advanceTimersByTimeAsync(61_000);
  });
  expect(screen.getByRole("button", { name: "Reenviar link" })).toBeEnabled();
  expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
});

test("e-mail digitado vira texto, não HTML", async () => {
  signUpEmail.mockResolvedValue({ data: {}, error: null });
  renderForm();
  await fill();
  const notice = await screen.findByText(/enviamos um link de confirmação/);
  expect(notice.querySelector("img, script")).toBeNull();
});
