import { Link, Navigate, useSearchParams } from "react-router";
import { LoginForm } from "@/features/auth/login-form";
import { safeNext } from "@/features/auth/safe-next";
import { useMe } from "@/features/auth/use-me";

export function LoginPage() {
  const [params] = useSearchParams();
  const me = useMe();
  const next = params.get("next");

  if (me.data) return <Navigate to={safeNext(next)} replace />;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-8 p-6">
      <Link to="/" className="text-2xl font-bold" aria-label="Gira, página inicial">
        gira<span aria-hidden="true">.</span>
      </Link>
      <section aria-labelledby="login-title" className="space-y-6">
        <div className="space-y-2">
          <h1 id="login-title" className="text-2xl font-semibold">
            Entrar no Gira
          </h1>
          <p className="text-sm text-muted-foreground">
            Gestão Inteligente de Recursos Acadêmicos. Use sua conta institucional (@ufpe.br ou @cin.ufpe.br) para continuar com acesso seguro ao sistema.
          </p>
        </div>
        <LoginForm errorCode={params.get("error")} verified={params.get("verified") === "1"} next={next} />
        <p className="text-xs text-muted-foreground">
          O acesso fica restrito a contas institucionais verificadas.
        </p>
      </section>
    </main>
  );
}
