import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/error-message";
import { idSchema } from "@/lib/schemas";
import { isNameTakenError, NAME_TAKEN_MESSAGE, useCreateCoordination } from "./api";
import { coordinationNameSchema, type CoordinationNameValues } from "./schemas";

export function CoordinationCreateForm({ onCreated }: { onCreated: (coordinationId: string) => void }) {
  const id = useId();
  const create = useCreateCoordination();
  const form = useForm<CoordinationNameValues>({
    resolver: zodResolver(coordinationNameSchema),
    defaultValues: { name: "" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async ({ name }) => {
    try {
      const created = await create.mutateAsync(name);
      toast.success("Coordenação criada.");
      form.reset();
      // The id comes from the API but is still validated before it reaches the URL.
      const id = idSchema.safeParse(created.id);
      if (id.success) onCreated(id.data);
    } catch (error) {
      if (isNameTakenError(error)) form.setError("name", { message: NAME_TAKEN_MESSAGE });
      else toast.error(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Criar coordenação" className="space-y-1.5">
      <Label htmlFor={id}>Nome da nova coordenação</Label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          id={id}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? `${id}-error` : undefined}
          {...form.register("name")}
        />
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Criando..." : "Criar coordenação"}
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
