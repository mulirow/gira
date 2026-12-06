import type { OperationalStatus } from "./schemas";

export const STATUS_LABELS: Record<OperationalStatus, string> = {
  AVAILABLE: "Disponível",
  IN_MAINTENANCE: "Em manutenção",
  BROKEN: "Quebrado",
};

export const STATUS_OPTIONS = Object.entries(STATUS_LABELS) as [OperationalStatus, string][];

// Text for the "new bookings blocked" warning.
export const BLOCKED_REASON: Partial<Record<OperationalStatus, string>> = {
  IN_MAINTENANCE: "em manutenção",
  BROKEN: "quebrada",
};

export function countLabel(count: number): string {
  return `${count} ${count === 1 ? "sala" : "salas"}`;
}
