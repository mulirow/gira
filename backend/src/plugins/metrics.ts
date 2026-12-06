import type { FastifyInstance } from "fastify";
import type { Metrics } from "../lib/metrics.js";

// Measures every response by its route template (never the raw URL or query).
export function registerMetrics(app: FastifyInstance, metrics: Metrics): void {
  app.addHook("onResponse", async (request, reply) => {
    metrics.observeRequest(request.method, request.routeOptions.url, reply.statusCode, reply.elapsedTime / 1000);
  });
}
