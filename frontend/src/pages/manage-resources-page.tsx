import { Link } from "react-router";
import { QueryStatus } from "@/components/query-status";
import { useManagedResources } from "@/features/resources/api";
import { ManagedCoordinationSection } from "@/features/resources/managed-coordination-section";

export function ManageResourcesPage() {
  const managed = useManagedResources();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">Gerenciar salas</h1>
        <Link to="/resources" className="text-sm underline underline-offset-4">
          Voltar ao catálogo
        </Link>
      </div>
      <QueryStatus query={managed} loadingLabel="Carregando salas" errorTitle="Não foi possível carregar suas salas." />
      {managed.data?.length === 0 && (
        <div role="status" className="rounded-lg border p-6">
          <h2 className="font-semibold">Você não gerencia nenhuma coordenação ativa</h2>
          <p className="text-sm text-muted-foreground">Quando você for designado gestor, as salas aparecerão aqui.</p>
        </div>
      )}
      <div className="space-y-10">
        {managed.data?.map((group) => (
          <ManagedCoordinationSection key={group.coordination.id} group={group} />
        ))}
      </div>
    </div>
  );
}
