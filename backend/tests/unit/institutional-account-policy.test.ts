import { describe, expect, it } from "vitest";
import {
  isInstitutionalHostedDomain,
  normalizeInstitutionalDomainEmail,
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

describe("normalizeInstitutionalDomainEmail", () => {
  it("accepts the two domains without asking for verification, trimmed and lowercase", () => {
    expect(normalizeInstitutionalDomainEmail("  Ana@UFPE.br ")).toBe("ana@ufpe.br");
    expect(normalizeInstitutionalDomainEmail("ana@cin.ufpe.br")).toBe("ana@cin.ufpe.br");
  });

  it.each(["x@x.ufpe.br", "x@ufpe.br.evil.com", "x@ufpe.br.com", "x@evilufpe.br", "x@ufpe.br@evil.com", "ufpe.br", "@ufpe.br", ""])(
    "refuses %j",
    (email) => {
      expect(normalizeInstitutionalDomainEmail(email)).toBeNull();
    },
  );
});
