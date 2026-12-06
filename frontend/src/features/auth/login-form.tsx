import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "./auth-client";
import { GENERIC_ERROR, loginErrorMessage, urlErrorMessage, VERIFIED_MESSAGE } from "./auth-errors";
import { loginSchema, type LoginValues } from "./auth-schemas";
import { Field, PasswordInput } from "./password-input";
import { safeNext } from "./safe-next";
import { ME_KEY } from "./use-me";

type LoginFormProps = {
  errorCode?: string | null;
  verified?: boolean;
  next?: string | null;
};

export function LoginForm({ errorCode, verified = false, next }: LoginFormProps) {
  const uid = useId();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  // The URL values only select fixed texts; they are never rendered.
  const [error, setError] = useState(errorCode ? urlErrorMessage(errorCode) : "");
  const [isLoading, setIsLoading] = useState(false);
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const showVerified = verified && !errorCode && !error;

  async function signInWithGoogle() {
    setError("");
    setIsLoading(true);
    const { origin } = window.location;

    try {
      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL: origin + safeNext(next),
        errorCallbackURL: `${origin}/login?error=unauthorized_email`,
      });

      if (result.error) {
        setError("Use uma conta institucional verificada para continuar.");
        setIsLoading(false);
      }
    } catch {
      setError("Não foi possível iniciar o acesso. Tente novamente.");
      setIsLoading(false);
    }
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setError("");
    try {
      const result = await authClient.signIn.email({
        email: values.email,
        password: values.password,
        callbackURL: "/login?verified=1",
      });
      if (result.error) {
        setError(loginErrorMessage(result.error));
        return;
      }
    } catch {
      setError(GENERIC_ERROR);
      return;
    }
    form.reset();
    // Drop anything a previous user left in the cache before going in.
    queryClient.clear();
    await queryClient.invalidateQueries({ queryKey: ME_KEY });
    void navigate(safeNext(next), { replace: true });
  });

  const busy = isLoading || isSubmitting;

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {showVerified && (
        <Alert>
          <AlertDescription>{VERIFIED_MESSAGE}</AlertDescription>
        </Alert>
      )}
      <Button className="w-full" size="lg" onClick={signInWithGoogle} disabled={busy}>
        {isLoading ? "Conectando ao Google..." : "Continuar com Google"}
      </Button>
      <div className="flex items-center gap-3 text-sm text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        ou
        <span className="h-px flex-1 bg-border" />
      </div>
      <form onSubmit={onSubmit} noValidate className="space-y-4" aria-label="Entrar com e-mail e senha">
        <Field id={`${uid}-email`} label="E-mail" error={errors.email?.message}>
          {(control) => (
            <Input
              {...control}
              type="email"
              inputMode="email"
              autoComplete="email"
              {...form.register("email")}
            />
          )}
        </Field>
        <Field id={`${uid}-password`} label="Senha" error={errors.password?.message}>
          {(control) => <PasswordInput {...control} autoComplete="current-password" {...form.register("password")} />}
        </Field>
        <Button type="submit" variant="outline" className="w-full" size="lg" disabled={busy}>
          {isSubmitting ? "Entrando..." : "Entrar"}
        </Button>
      </form>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link to="/forgot-password" className="underline underline-offset-4">
          Esqueci a senha
        </Link>
        <Link to="/signup" className="underline underline-offset-4">
          Criar conta
        </Link>
      </div>
    </div>
  );
}
