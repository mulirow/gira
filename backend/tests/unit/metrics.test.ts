import { describe, expect, it } from "vitest";
import { authRouteLabel, createMetrics } from "../../src/lib/metrics.js";

const lines = async (metrics: ReturnType<typeof createMetrics>) => (await metrics.registry.metrics()).split("\n");

describe("createMetrics", () => {
  it("records latency with method, route template and status code only", async () => {
    const metrics = createMetrics();
    metrics.observeRequest("GET", "/api/bookings/:bookingId", 200, 0.02);
    const text = (await lines(metrics)).filter((l) => l.startsWith("gira_http_request_duration_seconds_count"));
    expect(text).toEqual(['gira_http_request_duration_seconds_count{method="GET",route="/api/bookings/:bookingId",status_code="200"} 1']);
  });

  it("uses unmatched for a missing route and other for an unknown method", async () => {
    const metrics = createMetrics();
    metrics.observeRequest("PURGE", undefined, 404, 0.001);
    expect((await lines(metrics)).join("\n")).toContain('method="other",route="unmatched",status_code="404"');
  });

  it("counts bookings by action, 429 by auth route and authz denials", async () => {
    const metrics = createMetrics();
    metrics.countBooking("approved");
    metrics.countBooking("approved");
    metrics.countAuthRateLimited("/api/auth/sign-in/email?x=1");
    metrics.countAuthzDenied();
    const text = (await lines(metrics)).join("\n");
    expect(text).toContain('gira_bookings_total{action="approved"} 2');
    expect(text).toContain('gira_auth_rate_limited_total{route="/sign-in/email"} 1');
    expect(text).toContain("gira_authz_denied_total 1");
  });

  it("has the default process metrics with the gira_ prefix and its own registry", async () => {
    const text = (await lines(createMetrics())).join("\n");
    expect(text).toContain("gira_process_cpu_user_seconds_total");
    expect(text).toContain("gira_nodejs_heap_size_used_bytes");
    expect(await lines(createMetrics())).not.toEqual([]);
  });
});

describe("authRouteLabel", () => {
  it.each([
    ["/api/auth/sign-in/email", "/sign-in/email"],
    ["/api/auth/sign-up/email?x=a@ufpe.br", "/sign-up/email"],
    ["/api/auth/callback/google?code=SECRET&state=s", "/callback/google"],
    ["/api/auth/reset-password/", "/reset-password"],
    ["/api/auth/callback/outro", "other"],
    ["/api/auth/qualquer-coisa-aleatoria-123", "other"],
    ["/api/auth", "other"],
    ["/api/me", "other"],
  ])("%s -> %s", (url, label) => {
    expect(authRouteLabel(url)).toBe(label);
  });
});
