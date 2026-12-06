import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { FastifyInstance } from "fastify";
import type { Env } from "../config/env.js";
import { jsonSchemaTransform, jsonSchemaTransformObject } from "fastify-type-provider-zod";

interface RequestBody {
  required?: boolean;
  content?: Record<string, { schema?: { anyOf?: Record<string, unknown>[] } }>;
}

// @fastify/swagger always marks a request body as required. A body schema that also accepts null
// (zod `.nullish()`) is an absent body in practice: document it as optional, with the object variant.
function markOptionalBodies(document: { paths?: Record<string, Record<string, { requestBody?: RequestBody }>> }) {
  for (const operations of Object.values(document.paths ?? {})) {
    for (const { requestBody } of Object.values(operations)) {
      for (const media of Object.values(requestBody?.content ?? {})) {
        const variants = media.schema?.anyOf;
        if (!requestBody || !variants?.some((variant) => variant.type === "null")) continue;
        requestBody.required = false;
        const [object] = variants.filter((variant) => variant.type !== "null");
        if (object) media.schema = object;
      }
    }
  }
}

export function registerOpenapi(app: FastifyInstance, env: Pick<Env, "NODE_ENV">): void {
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Gira API", version: "0.1.0" },
    },
    transform: jsonSchemaTransform,
    // Turns schemas registered with .meta({ id }) into components.schemas + $ref.
    transformObject: (input) => {
      const document = jsonSchemaTransformObject(input);
      markOptionalBodies(document as Parameters<typeof markOptionalBodies>[0]);
      return document;
    },
  });

  // Interactive docs only in development. Outside it the plugin is not registered at all, so /docs,
  // /docs/json, /docs/yaml and /docs/static/* do not exist (404), instead of existing and being hidden.
  if (env.NODE_ENV === "development") {
    app.register(swaggerUi, {
      routePrefix: "/docs",
      // Assets come from the package itself (no CDN) and the CSP header is kept.
      staticCSP: true,
    });
  }

  app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
}
