import swagger from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import { jsonSchemaTransform, jsonSchemaTransformObject } from "fastify-type-provider-zod";

export function registerOpenapi(app: FastifyInstance): void {
  app.register(swagger, {
    openapi: {
      openapi: "3.1.0",
      info: { title: "Gira API", version: "0.1.0" },
    },
    transform: jsonSchemaTransform,
    // Turns schemas registered with .meta({ id }) into components.schemas + $ref.
    transformObject: jsonSchemaTransformObject,
  });

  app.get("/openapi.json", { schema: { hide: true } }, async () => app.swagger());
}
