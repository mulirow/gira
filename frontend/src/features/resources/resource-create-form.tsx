import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/error-message";
import { isNameTakenError, NAME_TAKEN_MESSAGE, useCreateResource } from "./api";
import { resourceCreateSchema, type ResourceCreateValues } from "./schemas";
import { STATUS_OPTIONS } from "./status-labels";

export function ResourceCreateForm({ coordinationId }: { coordinationId: string }) {
  const uid = useId();
  const create = useCreateResource();
  const form = useForm<ResourceCreateValues>({
    resolver: zodResolver(resourceCreateSchema),
    defaultValues: { name: "", description: "", operationalStatus: "AVAILABLE" },
  });
  const { errors, isSubmitting } = form.formState;

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await create.mutateAsync({ ...values, coordinationId });
      toast.success("Sala cadastrada.");
      form.reset();
    } catch (error) {
      if (isNameTakenError(error)) form.setError("name", { message: NAME_TAKEN_MESSAGE });
      else toast.error(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-3 rounded-lg border p-4" aria-label="Cadastrar sala">
      <h3 className="font-medium">Cadastrar sala</h3>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-name`}>Nome</Label>
        <Input
          id={`${uid}-name`}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? `${uid}-name-error` : undefined}
          {...form.register("name")}
        />
        {errors.name && (
          <p id={`${uid}-name-error`} className="text-sm text-destructive">
            {errors.name.message}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-description`}>Descrição</Label>
        <Textarea
          id={`${uid}-description`}
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? `${uid}-description-error` : undefined}
          {...form.register("description")}
        />
        {errors.description && (
          <p id={`${uid}-description-error`} className="text-sm text-destructive">
            {errors.description.message}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${uid}-status`}>Condição inicial</Label>
        <NativeSelect id={`${uid}-status`} {...form.register("operationalStatus")}>
          {STATUS_OPTIONS.map(([status, label]) => (
            <option key={status} value={status}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? "Cadastrando..." : "Cadastrar"}
      </Button>
    </form>
  );
}
