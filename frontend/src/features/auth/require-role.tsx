import { Navigate, Outlet } from "react-router";
import { Skeleton } from "@/components/ui/skeleton";
import { useMe } from "./use-me";

export type Role = "admin" | "manager";

export function RequireRole({ role }: { role: Role }) {
  const me = useMe();

  // Never render restricted content while the session is still loading.
  if (me.isPending) return <Skeleton className="h-32 w-full" role="status" aria-label="Carregando" />;
  if (!me.data) return null;

  const allowed = role === "admin" ? me.data.isAdmin : me.data.managedCoordinationIds.length > 0;
  return allowed ? <Outlet /> : <Navigate to="/dashboard" replace />;
}
