import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { type Plugin } from "vite";
import { defineConfig } from "vitest/config";

// sonner appends a <style> element at runtime, which the CSP (no inline styles) blocks. Its stylesheet is
// imported instead (components/ui/sonner.tsx), so the runtime injection is turned into a no-op.
const SONNER_INJECT = "function __insertCSS(code) {";
function sonnerWithoutStyleInjection(): Plugin {
  return {
    name: "sonner-without-style-injection",
    enforce: "pre",
    transform(code, id) {
      if (!/[\\/]sonner[\\/]dist[\\/]index\.mjs$/.test((id.split("?")[0] ?? id))) return null;
      if (!code.includes(SONNER_INJECT)) throw new Error("sonner changed: update sonnerWithoutStyleInjection");
      return { code: code.replace(SONNER_INJECT, `${SONNER_INJECT} return;`), map: null };
    },
  };
}

const apiProxy = {
  "/api": { target: process.env.GIRA_API_PROXY_TARGET ?? "http://localhost:3333", changeOrigin: false },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), sonnerWithoutStyleInjection()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  build: {
    // No data: URIs (the CSP has no data: source) and no source maps in the shipped bundle.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
  // Same origin in dev and preview: the Origin header must reach the backend CSRF check untouched.
  server: { port: 5173, proxy: apiProxy },
  preview: { proxy: apiProxy },
  test: {
    environment: "jsdom",
    setupFiles: ["tests/setup.ts"],
    include: ["tests/**/*.test.{ts,tsx}"],
  },
});
