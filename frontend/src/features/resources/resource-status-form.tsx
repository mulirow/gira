import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { errorMessage } from "@/lib/error-message";
import { useUpdateResourceStatus } from "./api";
import { operationalStatusSchema, type OperationalStatus } from "./schemas";
import { STATUS_OPTIONS } from "./status-labels";

type ResourceStatusFormProps = { resourceId: string; resourceName: string; status: OperationalStatus };

export function ResourceStatusForm({ resourceId, resourceName, status }: ResourceStatusFormProps) {
  const id = useId();
  const [value, setValue] = useState(status);
  const update = useUpdateResourceStatus(resourceId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    try {
      await update.mutateAsync(value);
      toast.success("Condição operacional atualizada.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-wrap items-end gap-2">
      <div className="min-w-40 flex-1 space-y-1.5">
        <Label htmlFor={id}>Condição operacional</Label>
        <NativeSelect
          id={id}
          aria-label={`Condição operacional de ${resourceName}`}
          value={value}
          onChange={(event) => {
            const parsed = operationalStatusSchema.safeParse(event.target.value);
            if (parsed.success) setValue(parsed.data);
          }}
        >
          {STATUS_OPTIONS.map(([option, label]) => (
            <option key={option} value={option}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit" variant="secondary" disabled={update.isPending}>
        {update.isPending ? "Salvando..." : "Salvar"}
      </Button>
    </form>
  );
}
