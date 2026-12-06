import { zodResolver } from "@hookform/resolvers/zod";
import { useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { rejectionSchema, type RejectionValues } from "./schemas";

type RejectFormProps = {
  disabled: boolean;
  onSubmit: (reason: string) => Promise<void>;
  onCancel: () => void;
};

const MAX_REASON = 300;

export function RejectForm({ disabled, onSubmit, onCancel }: RejectFormProps) {
  const id = useId();
  const form = useForm<RejectionValues>({ resolver: zodResolver(rejectionSchema), defaultValues: { reason: "" } });
  const reason = useWatch({ control: form.control, name: "reason" });
  const { errors } = form.formState;
  const length = reason.trim().length;

  return (
    <form
      noValidate
      aria-label="Recusar solicitação"
      className="space-y-2"
      onSubmit={form.handleSubmit(({ reason: value }) => onSubmit(value))}
    >
      <Label htmlFor={id}>Motivo da recusa</Label>
      <Textarea
        id={id}
        rows={3}
        aria-invalid={Boolean(errors.reason)}
        aria-describedby={`${id}-count${errors.reason ? ` ${id}-error` : ""}`}
        {...form.register("reason")}
      />
      <p id={`${id}-count`} className={length > MAX_REASON ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
        {length}/{MAX_REASON}
      </p>
      {errors.reason && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {errors.reason.message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" disabled={disabled}>
          Confirmar recusa
        </Button>
        <Button type="button" variant="outline" disabled={disabled} onClick={onCancel}>
          Voltar
        </Button>
      </div>
    </form>
  );
}
