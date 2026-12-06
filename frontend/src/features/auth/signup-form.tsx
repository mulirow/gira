import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { Link } from "react-router";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "./auth-client";
import { rateLimitOrGeneric } from "./auth-errors";
import { signupSchema, type SignupValues } from "./auth-schemas";
import { Field, PasswordInput } from "./password-input";

// Fixed, never derived from the URL or from `next`.
const VERIFIED_CALLBACK = "/login?verified=1";
const RESEND_WAIT_SECONDS = 60;

function VerifyEmailNotice({ email }: { email: string }) {
  const [error, setError] = useState("");
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [isSending, setIsSending] = useState(false);

  const isWaiting = secondsLeft > 0;
  useEffect(() => {
    if (!isWaiting) return;
    const timer = window.setInterval(() => setSecondsLeft((current) => Math.max(0, current - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [isWaiting]);

  async function resend() {
    setError("");
    setIsSending(true);
    setSecondsLeft(RESEND_WAIT_SECONDS);
    try {
      const result = await authClient.sendVerificationEmail({ email, callbackURL: VERIFIED_CALLBACK });
      if (result.error) setError(rateLimitOrGeneric(result.error));
    } catch {
      setError(rateLimitOrGeneric(null));
    } finally {
      setIsSending(false);
    }
  }

  return (
    <section aria-labelledby="verify-title" className="space-y-4">
      <h2 id="verify-title" className="text-xl font-semibold">
        Verifique seu e-mail
      </h2>
      <p className="text-sm">
        Se este e-mail puder ser usado, enviamos um link de confirmação para {email}. Ele vale 1 hora. Confira também o
        spam.
      </p>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button type="button" variant="outline" onClick={() => void resend()} disabled={isSending || secondsLeft > 0}>
        {secondsLeft > 0 ? `Reenviar link (${secondsLeft} s)` : "Reenviar link"}
      </Button>
      <p className="text-sm">
        <Link to="/login" className="underline underline-offset-4">
          Voltar para o login
        </Link>
      </p>
    </section>
  );
}

export function SignupForm() {
  const uid = useId();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState("");
  const form = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { name: "", email: "", password: "", confirmPassword: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    setError("");
    try {
      const result = await authClient.signUp.email({
        name: values.name,
        email: values.email,
        password: values.password,
        callbackURL: VERIFIED_CALLBACK,
      });
      // Any other answer shows the same screen, so the page never reveals whether the e-mail has an account.
      if (result.error?.status === 429) {
        setError(rateLimitOrGeneric(result.error));
        return;
      }
      if (result.error?.status === 400) {
        setError("Não foi possível criar a conta. Confira os dados e tente novamente.");
        return;
      }
    } catch {
      setError(rateLimitOrGeneric(null));
      return;
    }
    setSentTo(values.email);
    form.reset();
  });

  if (sentTo) return <VerifyEmailNotice email={sentTo} />;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Field id={`${uid}-name`} label="Nome" error={errors.name?.message}>
        {(control) => <Input {...control} autoComplete="name" {...form.register("name")} />}
      </Field>
      <Field id={`${uid}-email`} label="E-mail institucional" error={errors.email?.message}>
        {(control) => (
          <Input {...control} type="email" inputMode="email" autoComplete="email" {...form.register("email")} />
        )}
      </Field>
      <Field id={`${uid}-password`} label="Senha" error={errors.password?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("password")} />}
      </Field>
      <Field id={`${uid}-confirm`} label="Confirmar senha" error={errors.confirmPassword?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("confirmPassword")} />}
      </Field>
      <Button type="submit" className="w-full" size="lg" disabled={isSubmitting}>
        {isSubmitting ? "Criando conta..." : "Criar conta"}
      </Button>
      <p className="text-sm">
        Já tem conta?{" "}
        <Link to="/login" className="underline underline-offset-4">
          Entrar
        </Link>
      </p>
    </form>
  );
}
