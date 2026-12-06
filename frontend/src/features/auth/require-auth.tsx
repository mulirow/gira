import { Navigate, Outlet, useLocation } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "./use-me";

export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending) {
    return (
      <div className="mx-auto w-full max-w-5xl space-y-4 p-4" role="status" aria-label="Carregando sessão">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (me.isError) {
    return (
      <div className="mx-auto w-full max-w-md p-4">
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar sua sessão.</AlertTitle>
          <AlertDescription>
            <Button variant="outline" size="sm" onClick={() => void me.refetch()}>
              Tentar novamente
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return <Outlet />;
}
