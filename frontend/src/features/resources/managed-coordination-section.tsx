import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/error-message";
import { useDeleteResource, type ManagedGroup, type Resource } from "./api";
import { ResourceCreateForm } from "./resource-create-form";
import { ResourceEditForm } from "./resource-edit-form";
import { ResourceStatusForm } from "./resource-status-form";
import { countLabel, STATUS_LABELS } from "./status-labels";

function ManagedResourceItem({ resource }: { resource: Resource }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useDeleteResource(resource.id);

  async function confirmDelete() {
    try {
      await remove.mutateAsync();
      toast.success("Sala excluída.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setConfirming(false);
    }
  }

  return (
    <li className="space-y-3 rounded-lg border p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <ResourceEditForm resourceId={resource.id} name={resource.name} description={resource.description} />
        </div>
        <Badge variant={resource.operationalStatus === "AVAILABLE" ? "secondary" : "destructive"}>
          {STATUS_LABELS[resource.operationalStatus]}
        </Badge>
      </div>
      <ResourceStatusForm resourceId={resource.id} resourceName={resource.name} status={resource.operationalStatus} />
      <Button variant="outline" size="sm" aria-label={`Excluir sala ${resource.name}`} onClick={() => setConfirming(true)}>
        Excluir sala
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Excluir sala?"
        description="A exclusão é permanente e só está disponível para salas sem histórico de reservas."
        confirmLabel="Confirmar exclusão"
        isPending={remove.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </li>
  );
}

export function ManagedCoordinationSection({ group }: { group: ManagedGroup }) {
  const { coordination, resources } = group;

  return (
    <section aria-labelledby={`managed-${coordination.id}`} className="space-y-4">
      <h2 id={`managed-${coordination.id}`} className="flex flex-wrap items-baseline gap-2 text-lg font-semibold">
        <span className="break-words">{coordination.name}</span>
        <span className="text-sm font-normal text-muted-foreground">{countLabel(resources.length)}</span>
      </h2>
      <ResourceCreateForm coordinationId={coordination.id} />
      {resources.length === 0 ? (
        <p className="text-sm text-muted-foreground">Ainda não há salas cadastradas nesta coordenação.</p>
      ) : (
        <ul className="grid gap-3">
          {resources.map((resource) => (
            <ManagedResourceItem key={resource.id} resource={resource} />
          ))}
        </ul>
      )}
    </section>
  );
}
