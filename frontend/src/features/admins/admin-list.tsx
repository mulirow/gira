import { useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useMe } from "@/features/auth/use-me";
import { errorMessage } from "@/lib/error-message";
import { useRevokeAdmin, type AdminUser } from "./api";

export function AdminList({ admins }: { admins: AdminUser[] }) {
  const me = useMe();
  const [target, setTarget] = useState<AdminUser | null>(null);
  const revoke = useRevokeAdmin();
  const busy = useRef(false);
  const onlyOne = admins.length < 2;
  const isSelf = target !== null && target.id === me.data?.id;

  async function confirmRevoke() {
    if (!target || busy.current) return;
    busy.current = true;
    try {
      await revoke.mutateAsync(target.id);
      toast.success("Acesso de administrador removido.");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      busy.current = false;
      setTarget(null);
    }
  }

  return (
    <section aria-labelledby="admin-list-heading" className="space-y-2">
      <h2 id="admin-list-heading" className="font-semibold">
        Administradores <span className="text-muted-foreground">({admins.length})</span>
      </h2>
      <ul className="grid gap-2">
        {admins.map((admin) => (
          <li key={admin.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
            <div className="min-w-0 text-sm">
              <p className="font-medium break-words">
                {admin.name} {admin.id === me.data?.id && <Badge variant="secondary">você</Badge>}
              </p>
              <p className="break-all text-muted-foreground">{admin.email}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Remover administrador ${admin.name}`}
              disabled={onlyOne}
              title={onlyOne ? "É preciso ter outro administrador antes" : undefined}
              onClick={() => setTarget(admin)}
            >
              Remover administrador
            </Button>
          </li>
        ))}
      </ul>
      {onlyOne && <p className="text-sm text-muted-foreground">É preciso ter outro administrador antes de remover este.</p>}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Remover administrador?"
        description={
          isSelf
            ? "Você perderá o acesso de administrador e sairá desta tela."
            : `${target?.name ?? ""} perderá o acesso de administrador.`
        }
        confirmLabel="Confirmar remoção"
        isPending={revoke.isPending}
        onConfirm={() => void confirmRevoke()}
      />
    </section>
  );
}
