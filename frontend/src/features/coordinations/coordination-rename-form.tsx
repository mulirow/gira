import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/error-message";
import { isNameTakenError, NAME_TAKEN_MESSAGE, useRenameCoordination } from "./api";
import { coordinationNameSchema, type CoordinationNameValues } from "./schemas";

type CoordinationRenameFormProps = { coordinationId: string; name: string };

export function CoordinationRenameForm({ coordinationId, name }: CoordinationRenameFormProps) {
  const id = useId();
  const rename = useRenameCoordination(coordinationId);
  const form = useForm<CoordinationNameValues>({
    resolver: zodResolver(coordinationNameSchema),
    values: { name },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await rename.mutateAsync(values.name);
      toast.success("Coordenação atualizada.");
    } catch (error) {
      if (isNameTakenError(error)) form.setError("name", { message: NAME_TAKEN_MESSAGE });
      else toast.error(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Renomear coordenação" className="space-y-1.5">
      <Label htmlFor={id}>Nome da coordenação</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? `${id}-error` : undefined}
          {...form.register("name")}
        />
        <Button type="submit" variant="secondary" disabled={isSubmitting}>
          {isSubmitting ? "Salvando..." : "Salvar"}
        </Button>
      </div>
      {errors.name && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {errors.name.message}
        </p>
      )}
    </form>
  );
}
