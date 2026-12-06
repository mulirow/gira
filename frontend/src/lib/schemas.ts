import { z } from "zod";

// Same charset as the backend idSchema: keeps "/", ".." and control chars out of request paths.
export const idSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/);

// Control and invisible characters never belong in names or searches (mirrors the backend).
const SINGLE_LINE = /^[^\p{Cc}\p{Cf}]+$/u;
const MULTILINE = /^(?:[^\p{Cc}\p{Cf}]|[\n\r\t])+$/u;

function text(min: number, max: number, pattern: RegExp, invalid: string) {
  return z
    .string()
    .trim()
    .min(min, min === 1 ? "Preencha este campo." : `Use pelo menos ${min} caracteres.`)
    .max(max, `Use no máximo ${max} caracteres.`)
    .regex(pattern, invalid);
}

export const singleLineTextSchema = (min: number, max: number) =>
  text(min, max, SINGLE_LINE, "Não pode conter caracteres de controle ou invisíveis.");

export const multilineTextSchema = (min: number, max: number) =>
  text(min, max, MULTILINE, "Não pode conter caracteres de controle ou invisíveis, exceto quebras de linha.");
