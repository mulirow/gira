import { readdirSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Enforces the file naming convention described in the Backend role ("Estrutura e nomes").
const backendDir = fileURLToPath(new URL("../..", import.meta.url));

function listTypeScriptFiles(root: string, relativeDir = ""): string[] {
  return readdirSync(join(root, relativeDir), { withFileTypes: true }).flatMap((entry) => {
    const relativePath = posix.join(relativeDir, entry.name);
    if (entry.isDirectory()) return relativePath === "generated" ? [] : listTypeScriptFiles(root, relativePath);
    return entry.name.endsWith(".ts") ? [relativePath] : [];
  });
}

const sourceFiles = listTypeScriptFiles(join(backendDir, "src"));
const unitTests = listTypeScriptFiles(join(backendDir, "tests/unit"));
const integrationTests = listTypeScriptFiles(join(backendDir, "tests/integration"));
const supportFiles = listTypeScriptFiles(join(backendDir, "tests/support"));

// Explicit exceptions: anything not listed here must follow the rules.
const NOT_REPOSITORY_FILES = ["repositories/prisma-client.ts", "repositories/prisma-errors.ts"];
const NOT_TEST_FILES = ["helpers.ts"];

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LAYER_SUFFIX = /-(controller|service|repository|policy)$/;

function filesIn(folder: string): string[] {
  return sourceFiles.filter((file) => file.startsWith(`${folder}/`));
}

function violations(files: string[], rule: (file: string) => boolean): string[] {
  return files.filter((file) => !rule(file));
}

function baseName(file: string): string {
  return posix.basename(file).replace(/(\.test)?\.ts$/, "");
}

describe("layer suffixes", () => {
  it.each([
    ["controllers", "-controller.ts", []],
    ["services", "-service.ts", []],
    ["repositories", "-repository.ts", NOT_REPOSITORY_FILES],
    ["policies", "-policy.ts", []],
  ] as const)("every file in %s ends with %s", (folder, suffix, exceptions) => {
    const files = filesIn(folder);
    expect(files.length).toBeGreaterThan(0);
    const wrong = violations(
      files,
      (file) => exceptions.includes(file as never) || (posix.dirname(file) === folder && file.endsWith(suffix)),
    );
    expect(wrong).toEqual([]);
  });

  it.each(["routes", "schemas"])("no file in %s carries a layer suffix", (folder) => {
    expect(violations(filesIn(folder), (file) => !LAYER_SUFFIX.test(baseName(file)))).toEqual([]);
  });

  it("keeps the repository exceptions real (they exist and are the only ones)", () => {
    for (const file of NOT_REPOSITORY_FILES) expect(sourceFiles).toContain(file);
  });
});

describe("test files", () => {
  it("every file in tests/unit ends with .test.ts", () => {
    expect(violations(unitTests, (file) => file.endsWith(".test.ts"))).toEqual([]);
  });

  it("every file in tests/integration ends with .test.ts, except the listed helpers", () => {
    expect(violations(integrationTests, (file) => file.endsWith(".test.ts") || NOT_TEST_FILES.includes(file))).toEqual([]);
    for (const file of NOT_TEST_FILES) expect(integrationTests).toContain(file);
  });
});

describe("kebab-case", () => {
  it.each([
    ["src", sourceFiles],
    ["tests/unit", unitTests],
    ["tests/integration", integrationTests],
    ["tests/support", supportFiles],
  ] as const)("every file name in %s is kebab-case", (_folder, files) => {
    expect(violations([...files], (file) => KEBAB_CASE.test(baseName(file)))).toEqual([]);
  });
});
