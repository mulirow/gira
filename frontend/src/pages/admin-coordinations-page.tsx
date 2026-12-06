import { useSearchParams } from "react-router";
import { QueryStatus } from "@/components/query-status";
import { Badge } from "@/components/ui/badge";
import { useCoordinations } from "@/features/coordinations/api";
import { CoordinationCreateForm } from "@/features/coordinations/coordination-create-form";
import { CoordinationLifecycle } from "@/features/coordinations/coordination-lifecycle";
import { CoordinationList } from "@/features/coordinations/coordination-list";
import { CoordinationRenameForm } from "@/features/coordinations/coordination-rename-form";
import { ManagerList } from "@/features/coordinations/manager-list";
import { ManagerSearch } from "@/features/coordinations/manager-search";

export function AdminCoordinationsPage() {
  const [params, setParams] = useSearchParams();
  const coordinations = useCoordinations();
  const list = coordinations.data;
  // Only ids that exist in the API list are used; anything else falls back to the first active one.
  const selected =
    list?.find(({ id }) => id === params.get("coordinationId")) ?? list?.find(({ isActive }) => isActive) ?? list?.[0];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Coordenações e gestores</h1>
      <CoordinationCreateForm onCreated={(coordinationId) => setParams({ coordinationId })} />
      <QueryStatus query={coordinations} loadingLabel="Carregando coordenações" errorTitle="Não foi possível carregar as coordenações." />
      {list && list.length === 0 && (
        <div role="status" className="rounded-lg border p-6">
          <h2 className="font-semibold">Crie a primeira coordenação</h2>
          <p className="text-sm text-muted-foreground">Depois, você poderá encontrar usuários e atribuí-los como gestores.</p>
        </div>
      )}
      {list && list.length > 0 && selected && (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-2">
            <h2 className="font-semibold">Coordenações</h2>
            <CoordinationList coordinations={list} selectedId={selected.id} />
          </div>
          <section key={selected.id} aria-labelledby="selected-coordination" className="min-w-0 space-y-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="selected-coordination" className="text-xl font-semibold break-words">
                {selected.name}
              </h2>
              <Badge variant={selected.isActive ? "secondary" : "outline"}>{selected.isActive ? "Ativa" : "Arquivada"}</Badge>
            </div>
            {selected.isActive && (
              <>
                <CoordinationRenameForm coordinationId={selected.id} name={selected.name} />
                <ManagerList coordinationId={selected.id} managers={selected.managers} />
                <ManagerSearch coordinationId={selected.id} />
              </>
            )}
            <CoordinationLifecycle coordinationId={selected.id} isActive={selected.isActive} />
          </section>
        </div>
      )}
    </div>
  );
}
