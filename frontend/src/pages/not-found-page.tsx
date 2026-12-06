import { Link } from "react-router";
import { buttonVariants } from "@/components/ui/button";

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">Página não encontrada</h1>
      <p className="text-sm text-muted-foreground">O endereço que você acessou não existe.</p>
      <Link to="/dashboard" className={buttonVariants({ className: "w-fit" })}>
        Ir para o painel
      </Link>
    </main>
  );
}
