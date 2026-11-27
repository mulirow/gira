import { afterEach, expect, test, vi } from "vitest";
import SignOutButton from "@/components/sign-out-button";

const signOut = vi.hoisted(() => vi.fn());

vi.mock("better-auth/react", () => ({
  createAuthClient: () => ({ signOut }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

test("só redireciona para o login depois de sair com sucesso", () => {
  const assign = vi.fn();
  vi.stubGlobal("window", { location: { assign } });

  SignOutButton().props.onClick();
  expect(signOut).toHaveBeenCalledOnce();
  expect(assign).not.toHaveBeenCalled();

  const [options] = signOut.mock.calls[0];
  options.fetchOptions.onSuccess();
  expect(assign).toHaveBeenCalledWith("/login");
});
