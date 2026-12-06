import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/error-message";
import { useRevokeManager, type Coordination } from "./api";

type Manager = Coordination["managers"][number];

export function ManagerList({ coordinationId, managers }: { coordinationId: string; managers: Manager[] }) {
  const [target, setTarget] = useState<Manager | null>(null);
  const revoke = useRevokeManager(coordinationId);

  async function confirmRevoke() {
    if (!target) return;
    try {
      await revoke.mutateAsync(target.id);
      toast.success("Acesso de gestor removido para esta coordenação.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setTarget(null);
    }
  }

  return (
    <section aria-labelledby="manager-list-heading" className="space-y-2">
      <h3 id="manager-list-heading" className="font-medium">
        Gestores desta coordenação <span className="text-muted-foreground">({managers.length})</span>
      </h3>
      {managers.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nenhum gestor atribuído.</p>
      ) : (
        <ul className="grid gap-2">
          {managers.map((manager) => (
            <li key={manager.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
              <div className="min-w-0 text-sm">
                <p className="font-medium break-words">{manager.name}</p>
                <p className="break-all text-muted-foreground">{manager.email}</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                aria-label={`Remover ${manager.name} desta coordenação`}
                onClick={() => setTarget(manager)}
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Remover gestor?"
        description={`${target?.name ?? ""} perderá o acesso de gestor a esta coordenação.`}
        confirmLabel="Confirmar remoção"
        isPending={revoke.isPending}
        onConfirm={() => void confirmRevoke()}
      />
    </section>
  );
}
