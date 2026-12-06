import { describe, expect, test } from "vitest";
import { safeNext } from "@/features/auth/safe-next";

describe("safeNext", () => {
  test.each(["/dashboard", "/dashboard?x=1", "/bookings?result=submitted#a"])("aceita %s", (value) => {
    expect(safeNext(value)).toBe(value);
  });

  test.each([
    null,
    undefined,
    "",
    "//x.com",
    "https://x.com",
    "/\\x.com",
    "/a\\b",
    "javascript:alert(1)",
    "dashboard",
    "/\t/x.com",
    "/\n/x.com",
    "/\r/x.com",
    "/ x",
    "/\u0000x",
    "/\u007fx",
    "/\t\t/x.com",
    "/a/\\x.com",
    "///x.com",
    "HTTP://x.com",
    "data:text/html,x",
  ])("recusa %j", (value) => {
    expect(safeNext(value)).toBe("/dashboard");
  });
});

test("destino vindo de URLSearchParams já decodificado (%09, %2F%2F, %5C) é recusado", () => {
  for (const raw of ["%2F%09%2Fx.com", "%2F%2Fx.com", "%2F%5Cx.com"]) {
    const next = new URLSearchParams(`next=${raw}`).get("next");
    expect(safeNext(next), raw).toBe("/dashboard");
  }
});
