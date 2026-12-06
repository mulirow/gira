import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import type { FastifyInstance } from "fastify";
import type { Env } from "../config/env.js";
import { jsonSchemaTransform, jsonSchemaTransformObject } from "fastify-type-provider-zod";

export function registerOpenapi(app: FastifyInstance, env: Pick<Env, "NODE_ENV">): void {
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Gira API", version: "0.1.0" },
    },
    transform: jsonSchemaTransform,
    // Turns schemas registered with .meta({ id }) into components.schemas + $ref.
    transformObject: jsonSchemaTransformObject,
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
