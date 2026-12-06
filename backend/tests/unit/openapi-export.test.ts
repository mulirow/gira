import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { generateOpenapi, OPENAPI_PATH } from "../../scripts/export-openapi.js";

describe("openapi.json", () => {
  it("is the document the app generates (run `npm run openapi:export -w backend` after changing a route)", async () => {
    expect(readFileSync(OPENAPI_PATH, "utf8")).toBe(await generateOpenapi());
  });

  it("exposes no auth routes, real hosts, secrets or personal e-mails", () => {
    const text = readFileSync(OPENAPI_PATH, "utf8");
    const document = JSON.parse(text) as { paths: Record<string, unknown>; servers?: unknown };
    expect(Object.keys(document.paths).filter((path) => path.startsWith("/api/auth"))).toEqual([]);
    expect(document.servers).toBeUndefined();
    for (const forbidden of ["@ufpe.br", "localhost:3333", "secret"]) {
      expect(text.toLowerCase(), forbidden).not.toContain(forbidden);
    }
  });
});
