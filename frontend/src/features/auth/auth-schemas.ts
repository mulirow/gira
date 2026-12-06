import { z } from "zod";
import { singleLineTextSchema } from "@/lib/schemas";
import { isInstitutionalEmail } from "./institutional-email";

const PASSWORD_MIN = 12;
const PASSWORD_MAX = 128;

const emailSchema = z.string().trim().min(1, "Informe seu e-mail.").pipe(z.email("Informe um e-mail válido."));

// Passwords are never trimmed or normalized.
const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN, `Use pelo menos ${PASSWORD_MIN} caracteres.`)
  .max(PASSWORD_MAX, `Use no máximo ${PASSWORD_MAX} caracteres.`);

const institutionalEmailSchema = emailSchema.refine(isInstitutionalEmail, {
  message: "Use um e-mail @ufpe.br ou @cin.ufpe.br.",
});

function withMatchingPasswords<T extends z.ZodType<{ password: string; confirmPassword: string }>>(schema: T) {
  return schema.refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "As senhas não são iguais.",
  });
}

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe sua senha.").max(PASSWORD_MAX, `Use no máximo ${PASSWORD_MAX} caracteres.`),
});

export const signupSchema = withMatchingPasswords(
  z.object({
    name: singleLineTextSchema(2, 100),
    email: institutionalEmailSchema,
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, "Confirme a senha."),
  }),
);

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = withMatchingPasswords(
  z.object({ password: newPasswordSchema, confirmPassword: z.string().min(1, "Confirme a senha.") }),
);

export type LoginValues = z.infer<typeof loginSchema>;
export type SignupValues = z.infer<typeof signupSchema>;
export type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;
