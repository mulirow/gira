import { Navigate, Outlet, useLocation } from "react-router";
import { QueryStatus } from "@/components/query-status";
import { useMe } from "./use-me";

export function RequireAuth() {
  const me = useMe();
  const location = useLocation();

  if (me.isPending || me.isError) {
    return (
      <div className="mx-auto w-full max-w-5xl p-4">
        <QueryStatus query={me} loadingLabel="Carregando sessão" errorTitle="Não foi possível carregar sua sessão." />
      </div>
    );
  }

  if (!me.data) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }

  return <Outlet />;
}
