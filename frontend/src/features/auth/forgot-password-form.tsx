import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "./auth-client";
import { rateLimitOrGeneric } from "./auth-errors";
import { forgotPasswordSchema, type ForgotPasswordValues } from "./auth-schemas";
import { Field } from "./password-input";

const SENT_MESSAGE =
  "Se houver uma conta com este e-mail, enviamos um link para criar uma nova senha. Ele vale 30 minutos.";

export function ForgotPasswordForm() {
  const uid = useId();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError("");
    try {
      const result = await authClient.requestPasswordReset({ email: values.email });
      if (result.error) {
        setError(rateLimitOrGeneric(result.error));
        return;
      }
    } catch {
      setError(rateLimitOrGeneric(null));
      return;
    }
    form.reset();
    setSent(true);
  });

  if (sent) {
    return (
      <div className="space-y-4">
        <Alert>
          <AlertDescription>{SENT_MESSAGE}</AlertDescription>
        </Alert>
        <Link to="/login" className="text-sm underline underline-offset-4">
          Voltar para o login
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Field id={`${uid}-email`} label="E-mail" error={errors.email?.message}>
        {(control) => (
          <Input {...control} type="email" inputMode="email" autoComplete="email" {...form.register("email")} />
        )}
      </Field>
      <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Enviando..." : "Enviar link"}
      </Button>
      <Link to="/login" className="text-sm underline underline-offset-4">
        Voltar para o login
      </Link>
    </form>
  );
}
