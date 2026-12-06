import { useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { authClient } from "./auth-client";
import { safeNext } from "./safe-next";

const ERROR_MESSAGES: Record<string, string> = {
  unauthorized_email:
    "Não foi possível confirmar sua conta. Entre com uma conta institucional verificada.",
};
const GENERIC_ERROR = "Não foi possível concluir o acesso. Tente novamente.";

type LoginFormProps = {
  errorCode?: string | null;
  next?: string | null;
};

export function LoginForm({ errorCode, next }: LoginFormProps) {
  // The ?error= value only selects a fixed text; it is never rendered.
  const [error, setError] = useState(
    errorCode ? (ERROR_MESSAGES[errorCode] ?? GENERIC_ERROR) : "",
  );
  const [isLoading, setIsLoading] = useState(false);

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

  return (
    <div className="space-y-4">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Button className="w-full" size="lg" onClick={signInWithGoogle} disabled={isLoading}>
        {isLoading ? "Conectando ao Google..." : "Continuar com Google"}
      </Button>
    </div>
  );
}
