import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

// sonner appends a <style> element at runtime, which the CSP (no inline styles) blocks. Its stylesheet is
// imported instead (components/ui/sonner.tsx), so the runtime injection is turned into a no-op.
const SONNER_INJECT = "function __insertCSS(code) {";
function sonnerWithoutStyleInjection(): Plugin {
  return {
    name: "sonner-without-style-injection",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]sonner[\\/]dist[\\/]index\.mjs$/.test(id.replace(/\?.*$/, ""))) return null;
      if (!code.includes(SONNER_INJECT)) throw new Error("sonner changed: update sonnerWithoutStyleInjection");
      return { code: code.replace(SONNER_INJECT, `${SONNER_INJECT} return;`), map: null };
    },
  };
}

type Env = Record<string, string>;

function requireEnv(env: Env, key: string): string {
  const value = env[key];
  if (!value) throw new Error(`Defina ${key} em frontend/.env (copie frontend/.env.example).`);
  return value;
}

function requirePort(env: Env, key: string): number {
  const port = Number(requireEnv(env, key));
  if (!Number.isInteger(port) || port < 1 || port > 0xffff) throw new Error(`${key} deve ser uma porta válida.`);
  return port;
}

// Dev and preview need their port and the API target from the environment; build and tests need nothing.
function serverOptions(env: Env, portKey: string) {
  const port = requirePort(env, portKey);
  const target = requireEnv(env, "GIRA_API_PROXY_TARGET");
  // Same origin in dev and preview: the Origin header must reach the backend CSRF check untouched.
  return { port, strictPort: true, proxy: { "/api": { target, changeOrigin: false } } };
}

// GIRA_ variables are read here only (the Vite env prefix stays VITE_), so they never reach the bundle.
export default defineConfig(({ command, mode, isPreview }) => {
  const env = loadEnv(mode, import.meta.dirname, "GIRA_");
  const needsServer = command === "serve" && mode !== "test";
  return {
    server: needsServer && !isPreview ? serverOptions(env, "GIRA_DEV_PORT") : undefined,
    preview: needsServer && isPreview ? serverOptions(env, "GIRA_PREVIEW_PORT") : undefined,
    plugins: [react(), tailwindcss(), sonnerWithoutStyleInjection()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
    },
    build: {
      // No data: URIs (the CSP has no data: source) and no source maps in the shipped bundle.
      assetsInlineLimit: 0,
      sourcemap: false,
    },
    test: {
      environment: "jsdom",
      setupFiles: ["tests/setup.ts"],
      include: ["tests/**/*.test.{ts,tsx}"],
    },
  };
});
