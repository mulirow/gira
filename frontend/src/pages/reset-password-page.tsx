import { Link } from "react-router";
import { ResetPasswordForm } from "@/features/auth/reset-password-form";

export function ResetPasswordPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-8 p-6">
      <Link to="/" className="text-2xl font-bold" aria-label="Gira, página inicial">
        gira<span aria-hidden="true">.</span>
      </Link>
      <section aria-labelledby="page-title" className="space-y-6">
        <h1 id="page-title" className="text-2xl font-semibold">
          Nova senha
        </h1>
        <ResetPasswordForm />
      </section>
    </main>
  );
}
