import { existsSync } from "node:fs";

// Ports come from e2e/.env (copy e2e/.env.example). The process environment wins over the file.
export function loadE2eEnv(): { apiPort: number; webPort: number } {
  const file = new URL("../.env", import.meta.url);
  if (existsSync(file)) process.loadEnvFile(file);
  return { apiPort: readPort("E2E_API_PORT"), webPort: readPort("E2E_WEB_PORT") };
}

function readPort(key: string): number {
  const value = process.env[key];
  if (!value) throw new Error(`Defina ${key} em e2e/.env (copie e2e/.env.example).`);
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 0xffff) throw new Error(`${key} deve ser uma porta válida.`);
  return port;
}
