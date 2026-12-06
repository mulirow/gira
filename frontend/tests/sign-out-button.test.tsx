import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, expect, test, vi } from "vitest";
import { SignOutButton } from "@/features/auth/sign-out-button";

const signOut = vi.hoisted(() => vi.fn());
vi.mock("@/features/auth/auth-client", () => ({ authClient: { signOut } }));

function setup() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(["me"], { name: "Maria" });
  const router = createMemoryRouter(
    [
      { path: "/dashboard", element: <SignOutButton /> },
      { path: "/login", element: <p>tela de login</p> },
    ],
    { initialEntries: ["/dashboard"] },
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

beforeEach(() => {
  signOut.mockReset();
});

test("só navega para o login e limpa o cache depois do sucesso", async () => {
  let finish: (value: { error: null }) => void = () => {};
  signOut.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const { queryClient, router } = setup();

  await userEvent.click(screen.getByRole("button", { name: "Sair" }));
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(queryClient.getQueryData(["me"])).toBeDefined();

  finish({ error: null });
  expect(await screen.findByText("tela de login")).toBeInTheDocument();
  expect(queryClient.getQueryData(["me"])).toBeUndefined();
});

test.each([
  ["erro do provedor", () => signOut.mockResolvedValue({ error: { message: "x" } })],
  ["falha de rede", () => signOut.mockImplementation(() => {
    throw new Error("offline");
  })],
])("%s: continua na tela e mantém o cache", async (_name, arrange) => {
  arrange();
  const { queryClient, router } = setup();

  await userEvent.click(screen.getByRole("button", { name: "Sair" }));

  await waitFor(() => expect(signOut).toHaveBeenCalledOnce());
  expect(router.state.location.pathname).toBe("/dashboard");
  expect(queryClient.getQueryData(["me"])).toBeDefined();
});
