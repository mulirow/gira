import { z } from "zod";

// Closed charset: covers cuid, UUID and better-auth ids, and keeps control characters
// (e.g. \u0000, which Postgres rejects), "/" and ".." out of queries and logs.
export const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

// Output schema: plain z.object, so fields outside the contract are stripped when serializing.
export const errorResponseSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    // Validation errors list the fields; booking errors name the local day or the position of the day.
    details: z
      .union([
        z.array(z.object({ path: z.string(), message: z.string() })),
        z.object({ day: z.string().optional(), dayIndex: z.number().optional() }),
      ])
      .optional(),
  })
  .meta({ id: "ErrorResponse" });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

// Control and invisible characters (newline, \u0000, zero-width space, RLO...) never belong in names or searches.
const SINGLE_LINE_TEXT = /^[^\p{Cc}\p{Cf}]+$/u;
const SINGLE_LINE_TEXT_MESSAGE = "Não pode conter caracteres de controle ou invisíveis.";
// Free text may also have line breaks and tabs; every other control or invisible character is still refused.
const MULTILINE_TEXT = /^(?:[^\p{Cc}\p{Cf}]|[\n\r\t])+$/u;
const MULTILINE_TEXT_MESSAGE = "Não pode conter caracteres de controle ou invisíveis, exceto quebras de linha e tabulação.";

export const singleLineTextSchema = (min: number, max: number) =>
  z.string().trim().min(min).max(max).regex(SINGLE_LINE_TEXT, SINGLE_LINE_TEXT_MESSAGE);

export const multilineTextSchema = (min: number, max: number) =>
  z.string().trim().min(min).max(max).regex(MULTILINE_TEXT, MULTILINE_TEXT_MESSAGE);
