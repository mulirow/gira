import { Link, Navigate } from "react-router";
import { ForgotPasswordForm } from "@/features/auth/forgot-password-form";
import { useMe } from "@/features/auth/use-me";

export function ForgotPasswordPage() {
  const me = useMe();

  if (me.data) return <Navigate to="/dashboard" replace />;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-8 p-6">
      <Link to="/" className="text-2xl font-bold" aria-label="Gira, página inicial">
        gira<span aria-hidden="true">.</span>
      </Link>
      <section aria-labelledby="page-title" className="space-y-6">
        <div className="space-y-2">
          <h1 id="page-title" className="text-2xl font-semibold">
            Esqueci a senha
          </h1>
          <p className="text-sm text-muted-foreground">
            Informe o e-mail da sua conta (@ufpe.br ou @cin.ufpe.br) para receber um link de nova senha.
          </p>
        </div>
        <ForgotPasswordForm />
      </section>
    </main>
  );
}
