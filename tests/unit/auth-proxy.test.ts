import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { expect, test } from "vitest";
import { config, proxy } from "@/proxy";

const origin = "http://127.0.0.1:3130";

test.each([
  ["/dashboard", true],
  ["/bookings", true],
  ["/bookings/history", true],
  ["/login", false],
  ["/api/auth/get-session", false],
])("aplica o proxy a %s conforme a configuração", (url, expected) => {
  expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url })).toBe(expected);
});

test("encaminha visitantes para o login preservando o destino interno e a consulta", async () => {
  const response = await proxy(new NextRequest(`${origin}/dashboard?result=canceled`));

  expect(response.status).toBe(307);
  const target = new URL(response.headers.get("location")!);
  expect(target.origin).toBe(origin);
  expect(target.pathname).toBe("/login");
  expect(target.searchParams.get("next")).toBe("/dashboard?result=canceled");
});

test("encaminha pedidos com cookie de sessão para a validação da página", async () => {
  const request = new NextRequest(`${origin}/bookings`, {
    headers: { cookie: "better-auth.session_token=example" },
  });
  const response = await proxy(request);

  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("x-middleware-next")).toBe("1");
});
