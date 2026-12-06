import { zodResolver } from "@hookform/resolvers/zod";
import { PencilIcon, XIcon } from "lucide-react";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/error-message";
import { isNameTakenError, NAME_TAKEN_MESSAGE, useUpdateResource } from "./api";
import { resourceDetailsSchema, type ResourceDetailsValues } from "./schemas";

type ResourceEditFormProps = { resourceId: string; name: string; description: string };

export function ResourceEditForm({ resourceId, name, description }: ResourceEditFormProps) {
  const uid = useId();
  const [isEditing, setIsEditing] = useState(false);
  const update = useUpdateResource(resourceId);
  const form = useForm<ResourceDetailsValues>({
    resolver: zodResolver(resourceDetailsSchema),
    values: { name, description },
  });
  const { errors, isSubmitting } = form.formState;
  const formId = `${uid}-form`;

  function close() {
    form.reset();
    setIsEditing(false);
  }

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await update.mutateAsync(values);
      toast.success("Informações da sala atualizadas.");
      setIsEditing(false);
    } catch (error) {
      if (isNameTakenError(error)) form.setError("name", { message: NAME_TAKEN_MESSAGE });
      else toast.error(errorMessage(error));
    }
  });

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-start justify-between gap-2">
        {!isEditing && <h3 className="min-w-0 font-medium break-words">{name}</h3>}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto size-8 shrink-0"
          aria-label={isEditing ? `Fechar edição de ${name}` : `Editar nome e descrição de ${name}`}
          aria-expanded={isEditing}
          aria-controls={formId}
          onClick={() => (isEditing ? close() : setIsEditing(true))}
        >
          {isEditing ? <XIcon aria-hidden="true" /> : <PencilIcon aria-hidden="true" />}
        </Button>
      </div>
      {!isEditing && <p className="text-sm whitespace-pre-line text-muted-foreground">{description}</p>}
      {isEditing && (
        <form id={formId} onSubmit={onSubmit} noValidate className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-name`}>Nome</Label>
            <Input
              id={`${formId}-name`}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? `${formId}-name-error` : undefined}
              {...form.register("name")}
            />
            {errors.name && (
              <p id={`${formId}-name-error`} className="text-sm text-destructive">
                {errors.name.message}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${formId}-description`}>Descrição</Label>
            <Textarea
              id={`${formId}-description`}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={errors.description ? `${formId}-description-error` : undefined}
              {...form.register("description")}
            />
            {errors.description && (
              <p id={`${formId}-description-error`} className="text-sm text-destructive">
                {errors.description.message}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Salvando..." : "Salvar alterações"}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
