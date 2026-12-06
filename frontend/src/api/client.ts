import createClient, { type Middleware } from "openapi-fetch";
import { z } from "zod";
import type { components, paths } from "./schema";

type ErrorResponse = components["schemas"]["ErrorResponse"];

// JSON body of a response entry in the generated schema (e.g. `Json<paths[...]["get"]["responses"][200]>`).
// JSON request body of an operation in the generated schema.
export type RequestBody<T> = T extends { requestBody?: { content: { "application/json": infer B } } } ? B : never;

export type Json<T> = T extends { content: { "application/json": infer B } } ? B : never;

// Only these two shapes are trusted from `details`; anything else (e.g. the validation array) is dropped.
const detailsSchema = z.strictObject({
  day: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/).optional(),
  dayIndex: z.number().int().min(0).max(30).optional(),
});
export type ApiErrorDetails = z.infer<typeof detailsSchema>;

export function parseErrorDetails(details: unknown): ApiErrorDetails | undefined {
  const parsed = detailsSchema.safeParse(details);
  return parsed.success ? parsed.data : undefined;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: ApiErrorDetails | undefined;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.details = parseErrorDetails(details);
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
      body.details,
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
