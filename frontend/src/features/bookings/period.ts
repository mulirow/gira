const pad = (value: number) => String(value).padStart(2, "0");

// "YYYY-MM" sent to the API; years outside 2000-2100 are refused (the backend reads "0030" as 1930).
export const MIN_YEAR = 2000;
export const MAX_YEAR = 2100;

export function monthParam(year: number, monthIndex: number): string | null {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) return null;
  if (!Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) return null;
  return `${year}-${pad(monthIndex + 1)}`;
}
