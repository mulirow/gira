import { describe, expect, it } from "vitest";
import {
  isInstitutionalHostedDomain,
  normalizeInstitutionalEmail,
} from "../../src/policies/institutional-account-policy.js";

describe("normalizeInstitutionalEmail", () => {
  it.each(["ana@ufpe.br", "ana@cin.ufpe.br"])("accepts verified %s", (email) => {
    expect(normalizeInstitutionalEmail(email, true)).toBe(email);
  });

  it("trims and lowercases", () => {
    expect(normalizeInstitutionalEmail("  Ana.Silva@UFPE.BR \n", true)).toBe("ana.silva@ufpe.br");
    expect(normalizeInstitutionalEmail("ANA@Cin.UFPE.br", true)).toBe("ana@cin.ufpe.br");
  });

  it("refuses unverified e-mails", () => {
    expect(normalizeInstitutionalEmail("ana@ufpe.br", false)).toBeNull();
  });

  it.each([
    "x@outro.ufpe.br",
    "x@ufpe.br.evil.com",
    "x@evilufpe.br",
    "x@evil.com",
    "x@ufpe.com",
    "x@.ufpe.br",
    "x@ufpe.br.",
    "ufpe.br",
    "@ufpe.br",
    "",
  ])("refuses %j", (email) => {
    expect(normalizeInstitutionalEmail(email, true)).toBeNull();
  });

  it("uses the domain after the last @", () => {
    expect(normalizeInstitutionalEmail("x@ufpe.br@evil.com", true)).toBeNull();
    expect(normalizeInstitutionalEmail("x@evil.com@ufpe.br", true)).toBe("x@evil.com@ufpe.br");
  });
});

describe("isInstitutionalHostedDomain", () => {
  it.each(["ufpe.br", "cin.ufpe.br", "UFPE.BR"])("accepts %s", (hd) => {
    expect(isInstitutionalHostedDomain(hd)).toBe(true);
  });

  it.each([undefined, null, "", "outro.ufpe.br", "evilufpe.br", "ufpe.br.evil.com", " ufpe.br", 42, {}])(
    "refuses %j",
    (hd) => {
      expect(isInstitutionalHostedDomain(hd)).toBe(false);
    },
  );
});
