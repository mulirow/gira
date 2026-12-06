import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) return sources(path);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".d.ts") ? [path] : [];
  });
}

describe("guardas estáticas de segurança do frontend", () => {
  const files = sources("src");

  test.each([
    ["dangerouslySetInnerHTML", /dangerouslySetInnerHTML/],
    ["eval / new Function", /\beval\(|new Function\(/],
    ["web storage ou cookie", /localStorage|sessionStorage|document\.cookie/],
    ["mailto montado com dado do usuário", /mailto:/],
    ["console", /\bconsole\./],
    ["credentials include", /credentials:\s*["']include["']/],
  ])("src não usa %s", (_name, pattern) => {
    expect(files.filter((file) => pattern.test(read(file)))).toEqual([]);
  });

  test("fetch só em api/client.ts e caminhos da API nunca montados por concatenação", () => {
    expect(files.filter((file) => file !== join("src", "api", "client.ts") && /\bfetch\(/.test(read(file)))).toEqual([]);
    expect(files.filter((file) => /["'`]\/api\/[^"'`]*(\$\{|["'`]\s*\+)/.test(read(file)))).toEqual([]);
  });

  test("index.html sem script/estilo inline nem CDN", () => {
    const html = read("index.html");
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/<style|style=|https?:\/\//);
  });

  test("vite não expõe o servidor de dev e só faz proxy de /api sem alterar a origem", () => {
    const config = read("vite.config.ts");
    expect(config).not.toMatch(/host:\s*(true|["']0\.0\.0\.0["'])|allowedHosts/);
    expect(config).toMatch(/"\/api":\s*\{\s*target,\s*changeOrigin:\s*false/);
    expect(config.match(/target\b/g)?.length).toBeGreaterThan(0);
    expect(config).toMatch(/strictPort:\s*true/);
  });

  test("vite.config.ts lê GIRA_ só pelo loadEnv, sem porta literal, sem ?? e sem mudar o envPrefix", () => {
    const config = read("vite.config.ts");
    expect(config).toMatch(/loadEnv\(mode, import\.meta\.dirname, "GIRA_"\)/);
    expect(config).not.toMatch(/\?\?|\b\d{4,5}\b|envPrefix|define:|process\.env/);
    expect(config).not.toMatch(/loadEnv\([^)]*,\s*""\)/);
  });

  test("o build não inlina assets (CSP sem data:) nem gera source maps", () => {
    const config = read("vite.config.ts");
    expect(config).toMatch(/assetsInlineLimit:\s*0\b/);
    expect(config).toMatch(/sourcemap:\s*false/);
  });

  test("o zod roda sem JIT (a sonda new Function viola a CSP) e é configurado antes de tudo", () => {
    expect(read("src/lib/zod-config.ts")).toMatch(/jitless:\s*true/);
    expect(read("src/main.tsx").trimStart().startsWith('import "@/lib/zod-config";')).toBe(true);
  });

  test("a injeção de <style> em runtime do sonner é neutralizada no build", () => {
    expect(read("vite.config.ts")).toMatch(/sonnerWithoutStyleInjection\(\)/);
  });

  test("não há datetime-local no frontend", () => {
    expect(files.filter((file) => /datetime-local/.test(read(file)))).toEqual([]);
  });

  test("toda imagem de avatar usa referrerPolicy no-referrer", () => {
    const offenders = files.filter((file) => /<(AvatarImage|img)\b/.test(read(file)) && !/referrerPolicy="no-referrer"/.test(read(file)));
    expect(offenders).toEqual([]);
  });

  test("nenhuma variável VITE_ com segredo", () => {
    for (const file of [...files, "vite.config.ts"]) {
      expect(read(file), file).not.toMatch(/VITE_\w*(SECRET|TOKEN|KEY|PASSWORD)/i);
    }
  });
});
