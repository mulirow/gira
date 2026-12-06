import { collectDefaultMetrics, Counter, Histogram, Registry } from "prom-client";

export type BookingAction = "requested" | "approved" | "rejected" | "canceled";

// Label values come from closed sets: a client cannot create new series with its URL, method or body.
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
const AUTH_ROUTES = new Set([
  "/sign-in/email",
  "/sign-up/email",
  "/sign-in/social",
  "/callback/google",
  "/send-verification-email",
  "/verify-email",
  "/change-password",
  "/request-password-reset",
  "/reset-password",
  "/sign-out",
  "/get-session",
]);
const AUTH_PREFIX = "/api/auth";
const UNMATCHED = "unmatched";
const OTHER = "other";

// Maps a request path under /api/auth to one of the known routes, never the raw URL.
export function authRouteLabel(url: string): string {
  const path = url.split("?", 1)[0] ?? "";
  const route = path.startsWith(AUTH_PREFIX) ? path.slice(AUTH_PREFIX.length).replace(/\/+$/, "") : "";
  return AUTH_ROUTES.has(route) ? route : OTHER;
}

export function createMetrics() {
  const registry = new Registry();
  collectDefaultMetrics({ register: registry, prefix: "gira_" });

  const httpDuration = new Histogram({
    name: "gira_http_request_duration_seconds",
    help: "HTTP request duration by route template.",
    labelNames: ["method", "route", "status_code"],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [registry],
  });
  const bookings = new Counter({
    name: "gira_bookings_total",
    help: "Booking actions that succeeded.",
    labelNames: ["action"],
    registers: [registry],
  });
  const authRateLimited = new Counter({
    name: "gira_auth_rate_limited_total",
    help: "Auth requests answered with 429.",
    labelNames: ["route"],
    registers: [registry],
  });
  const authzDenied = new Counter({ name: "gira_authz_denied_total", help: "Requests denied by authorization.", registers: [registry] });

  return {
    registry,
    // `route` is the Fastify template (or undefined when nothing matched).
    observeRequest(method: string, route: string | undefined, statusCode: number, seconds: number) {
      httpDuration
        .labels({ method: METHODS.has(method) ? method : OTHER, route: route ?? UNMATCHED, status_code: String(statusCode) })
        .observe(seconds);
    },
    countBooking: (action: BookingAction) => void bookings.labels({ action }).inc(),
    countAuthRateLimited: (url: string) => void authRateLimited.labels({ route: authRouteLabel(url) }).inc(),
    countAuthzDenied: () => void authzDenied.inc(),
  };
}

export type Metrics = ReturnType<typeof createMetrics>;
