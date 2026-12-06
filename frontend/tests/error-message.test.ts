import { expect, test } from "vitest";
import { ApiError } from "@/api/client";
import { errorMessage, GENERIC_ERROR_MESSAGE } from "@/lib/error-message";

test("erro de domínio 4xx mostra a mensagem do backend", () => {
  expect(errorMessage(new ApiError(409, "RESOURCE_NAME_TAKEN", "Já existe uma sala com esse nome."))).toBe(
    "Já existe uma sala com esse nome.",
  );
});

test.each([
  ["5xx com code", new ApiError(500, "INTERNAL", "stack: segredo")],
  ["4xx sem code", new ApiError(400, "UNKNOWN", "Bad Request")],
  ["erro de rede", new TypeError("fetch failed")],
  ["valor qualquer", "texto"],
])("%s mostra o texto genérico", (_name, error) => {
  expect(errorMessage(error)).toBe(GENERIC_ERROR_MESSAGE);
});

test("4xx com code mas sem mensagem usa o texto genérico", () => {
  expect(errorMessage(new ApiError(404, "RESOURCE_NOT_FOUND", ""))).toBe(GENERIC_ERROR_MESSAGE);
});

test.each([403, 409, 429])("%i com code mostra a mensagem do backend", (status) => {
  expect(errorMessage(new ApiError(status, "SOME_CODE", "Mensagem de domínio."))).toBe("Mensagem de domínio.");
});

test("nunca expõe details nem stack", () => {
  const error = Object.assign(new ApiError(500, "INTERNAL", "boom"), { details: [{ path: "x", message: "segredo" }] });
  expect(errorMessage(error)).toBe(GENERIC_ERROR_MESSAGE);
  expect(errorMessage(new Error("stack interna"))).toBe(GENERIC_ERROR_MESSAGE);
});
