import { Link, Navigate } from "react-router";
import { SignupForm } from "@/features/auth/signup-form";
import { useMe } from "@/features/auth/use-me";

export function SignupPage() {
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
            Criar conta
          </h1>
          <p className="text-sm text-muted-foreground">
            Para contas institucionais @ufpe.br e @cin.ufpe.br. Enviaremos um link para confirmar seu e-mail.
          </p>
        </div>
        <SignupForm />
      </section>
    </main>
  );
}
