import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "./auth-client";
import { GENERIC_ERROR, isInvalidTokenError, rateLimitOrGeneric } from "./auth-errors";
import { resetPasswordSchema, type ResetPasswordValues } from "./auth-schemas";
import { Field, PasswordInput } from "./password-input";
import { ME_KEY } from "./use-me";

function readTokenFromHash(): string | null {
  return new URLSearchParams(window.location.hash.slice(1)).get("token") || null;
}

type Outcome = "form" | "done" | "invalid";

export function ResetPasswordForm() {
  const uid = useId();
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(readTokenFromHash);
  const [outcome, setOutcome] = useState<Outcome>(token ? "form" : "invalid");
  const [error, setError] = useState("");
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;

  // The token is read once into memory above; the fragment leaves the URL as soon as the page mounts.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const onSubmit = form.handleSubmit(async (values) => {
    if (!token) return;
    setError("");
    try {
      const result = await authClient.resetPassword({ newPassword: values.password, token });
      if (result.error) {
        if (isInvalidTokenError(result.error)) {
          setToken(null);
          setOutcome("invalid");
        } else {
          setError(result.error.status === 429 ? rateLimitOrGeneric(result.error) : GENERIC_ERROR);
        }
        return;
      }
    } catch {
      setError(GENERIC_ERROR);
      return;
    }
    form.reset();
    setToken(null);
    setOutcome("done");
    // The backend drops every session: clear cached data and re-check who is logged in.
    queryClient.clear();
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  });

  if (outcome === "done") {
    return (
      <div className="space-y-4">
        <Alert>
          <AlertDescription>Senha alterada. Entre com a nova senha.</AlertDescription>
        </Alert>
        <Link to="/login" className="text-sm underline underline-offset-4">
          Ir para o login
        </Link>
      </div>
    );
  }

  if (outcome === "invalid") {
    return (
      <div className="space-y-4">
        <Alert variant="destructive">
          <AlertDescription>Link inválido ou expirado.</AlertDescription>
        </Alert>
        <Link to="/forgot-password" className="text-sm underline underline-offset-4">
          Pedir um novo link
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
      <Field id={`${uid}-password`} label="Nova senha" error={errors.password?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("password")} />}
      </Field>
      <Field id={`${uid}-confirm`} label="Confirmar nova senha" error={errors.confirmPassword?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("confirmPassword")} />}
      </Field>
      <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Salvando..." : "Salvar nova senha"}
      </Button>
    </form>
  );
}
