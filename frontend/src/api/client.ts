import createClient, { type Middleware } from "openapi-fetch";
import type { components, paths } from "./schema";

type ErrorResponse = components["schemas"]["ErrorResponse"];

// JSON body of a response entry in the generated schema (e.g. `Json<paths[...]["get"]["responses"][200]>`).
// JSON request body of an operation in the generated schema.
export type RequestBody<T> = T extends { requestBody?: { content: { "application/json": infer B } } } ? B : never;

export type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

async function readError(response: Response): Promise<Partial<ErrorResponse>> {
  try {
    return (await response.json()) as Partial<ErrorResponse>;
  } catch {
    return {};
  }
}

const throwOnError: Middleware = {
  async onResponse({ response }) {
    if (response.ok) return undefined;
    const body = await readError(response.clone());
    throw new ApiError(
      response.status,
      body.code ?? "UNKNOWN",
      body.message ?? response.statusText,
    );
  },
};

export const client = createClient<paths>({
  baseUrl: "",
  credentials: "same-origin",
  // Resolve fetch on every call (not at import time) so it can be intercepted in tests.
  fetch: (request) => globalThis.fetch(request),
});
client.use(throwOnError);
