import type { FastifyPluginAsync } from "fastify";
import type { Metrics } from "../lib/metrics.js";

// Internal only: the web proxy forwards /api/ and nothing else, so this never reaches a browser.
// Hidden from OpenAPI and silent in the request log (a scrape every 15 s would drown the log).
export const metricsRoutes: FastifyPluginAsync<{ metrics: Metrics }> = async (app, { metrics }) => {
  app.get("/metrics", { schema: { hide: true }, logLevel: "silent" }, async (_request, reply) => {
    return reply.type(metrics.registry.contentType).send(await metrics.registry.metrics());
  });
};
