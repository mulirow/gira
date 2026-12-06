import { describe, expect, it } from "vitest";
import { parseEmailArgument } from "../../src/cli/bootstrap-admin.js";

describe("parseEmailArgument", () => {
  it.each([
    [["--email", "a@ufpe.br"], "a@ufpe.br"],
    [["--email=a@ufpe.br"], "a@ufpe.br"],
  ])("accepts %j", (args, expected) => {
    expect(parseEmailArgument(args)).toBe(expected);
  });

  it.each([
    [[]],
    [["--email"]],
    [["--email="]],
    [["--email", "--force"]],
    [["--email", "a@ufpe.br", "--email", "b@ufpe.br"]],
    [["--email=a@ufpe.br", "--email=b@ufpe.br"]],
    [["--email", "a@ufpe.br", "--force"]],
    [["--email=a@ufpe.br", "extra"]],
    [["--user-id", "u1"]],
    [["--force"]],
    [["a@ufpe.br"]],
    [["--reset", "--email", "a@ufpe.br"]],
  ])("refuses %j", (args) => {
    expect(parseEmailArgument(args)).toBeNull();
  });
});
