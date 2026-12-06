import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/error-message";
import { useArchiveCoordination, useDeleteCoordination, useRestoreCoordination } from "./api";

type CoordinationLifecycleProps = { coordinationId: string; isActive: boolean };

export function CoordinationLifecycle({ coordinationId, isActive }: CoordinationLifecycleProps) {
  const [dialog, setDialog] = useState<"archive" | "delete" | null>(null);
  const archive = useArchiveCoordination(coordinationId);
  const restore = useRestoreCoordination(coordinationId);
  const remove = useDeleteCoordination(coordinationId);

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setDialog(null);
    }
  }

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      {isActive ? (
        <Button variant="outline" onClick={() => setDialog("archive")}>
          Arquivar coordenação
        </Button>
      ) : (
        <Button
          variant="outline"
          disabled={restore.isPending}
          onClick={() => void run(() => restore.mutateAsync(), "Coordenação restaurada.")}
        >
          Restaurar coordenação
        </Button>
      )}
      <Button variant="outline" onClick={() => setDialog("delete")}>
        Excluir coordenação permanentemente
      </Button>
      <ConfirmDialog
        open={dialog === "archive"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Arquivar coordenação?"
        description="O arquivamento retira as salas do catálogo de reservas e preserva o histórico. Resolva as solicitações pendentes e as reservas futuras ou em andamento antes de arquivar."
        confirmLabel="Confirmar arquivamento"
        isPending={archive.isPending}
        onConfirm={() => void run(() => archive.mutateAsync(), "Coordenação arquivada. O histórico foi preservado.")}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Excluir coordenação permanentemente?"
        description="A exclusão remove a coordenação e suas salas. Ela só é permitida quando todas as salas estão sem histórico de reservas."
        confirmLabel="Confirmar exclusão permanente"
        isPending={remove.isPending}
        onConfirm={() => void run(() => remove.mutateAsync(), "Coordenação e salas sem reservas excluídas.")}
      />
    </div>
  );
}
