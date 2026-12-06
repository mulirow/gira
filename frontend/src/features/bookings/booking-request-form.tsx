import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { QueryStatus } from "@/components/query-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCatalog, type CatalogResponse } from "@/features/resources/api";
import { BLOCKED_REASON } from "@/features/resources/status-labels";
import { errorMessage } from "@/lib/error-message";
import { idSchema } from "@/lib/schemas";
import { useRequestBooking } from "./api";
import { AvailabilityCalendar } from "./availability-calendar";
import { adjustEnd, minimumEnd, nextMinute, toLocalInputValue, toUtcIso } from "./period";
import { bookingRequestSchema, type BookingRequestValues } from "./schemas";

type Coordination = { id: string; name: string; resources: CatalogResponse["resources"] };

function groupByCoordination(catalog: CatalogResponse): Coordination[] {
  return catalog.coordinations
    .map((coordination) => ({
      ...coordination,
      resources: catalog.resources.filter((resource) => resource.coordinationId === coordination.id),
    }))
    .filter((coordination) => coordination.resources.length > 0);
}

// A `?resourceId=` is used only if it is well formed, in the catalog and available.
function findInitialResource(coordinations: Coordination[], resourceId: string | null | undefined) {
  const parsed = idSchema.safeParse(resourceId);
  if (!parsed.success) return undefined;
  for (const coordination of coordinations) {
    const resource = coordination.resources.find(({ id }) => id === parsed.data);
    if (resource?.operationalStatus === "AVAILABLE") return { coordinationId: coordination.id, resourceId: resource.id };
  }
  return undefined;
}

export function BookingRequestForm({ initialResourceId }: { initialResourceId?: string | null }) {
  const catalog = useCatalog({});

  if (!catalog.data) {
    return <QueryStatus query={catalog} loadingLabel="Carregando salas" errorTitle="Não foi possível carregar as salas." />;
  }
  const coordinations = groupByCoordination(catalog.data);
  if (coordinations.length === 0) {
    return (
      <div role="status" className="rounded-lg border p-6">
        <h2 className="font-semibold">Nenhuma sala cadastrada</h2>
        <p className="text-sm text-muted-foreground">Não há salas para reserva no momento.</p>
      </div>
    );
  }
  return <BookingRequestFields coordinations={coordinations} initial={findInitialResource(coordinations, initialResourceId)} />;
}

type FieldsProps = {
  coordinations: Coordination[];
  initial: { coordinationId: string; resourceId: string } | undefined;
};

function BookingRequestFields({ coordinations, initial }: FieldsProps) {
  const uid = useId();
  const [minimumStart] = useState(() => toLocalInputValue(nextMinute(new Date())));
  const [coordinationId, setCoordinationId] = useState(initial?.coordinationId ?? "");
  const [serverError, setServerError] = useState("");
  const request = useRequestBooking();
  const form = useForm<BookingRequestValues>({
    resolver: zodResolver(bookingRequestSchema),
    defaultValues: { resourceId: initial?.resourceId ?? "", startsAt: "", endsAt: "" },
  });
  const { errors, isSubmitting } = form.formState;
  const [resourceId, startsAt] = useWatch({ control: form.control, name: ["resourceId", "startsAt"] });

  const resources = coordinations.find(({ id }) => id === coordinationId)?.resources ?? [];
  const selected = resources.find(({ id }) => id === resourceId);
  const available = selected?.operationalStatus === "AVAILABLE";
  const endMin = minimumEnd(startsAt, minimumStart);

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError("");
    const start = toUtcIso(values.startsAt);
    const end = toUtcIso(values.endsAt);
    if (!start || !end) return;
    try {
      await request.mutateAsync({ resourceId: values.resourceId, days: [{ startsAt: start, endsAt: end }] });
      toast.success("Solicitação enviada com sucesso");
      form.reset({ resourceId: values.resourceId, startsAt: "", endsAt: "" });
    } catch (error) {
      setServerError(errorMessage(error));
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate aria-label="Solicitar reserva" className="space-y-4">
      {serverError && (
        <Alert variant="destructive">
          <AlertDescription>{serverError}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-coordination`}>Coordenação</Label>
          <NativeSelect
            id={`${uid}-coordination`}
            value={coordinationId}
            onChange={(event) => {
              setCoordinationId(event.target.value);
              form.setValue("resourceId", "");
            }}
          >
            <option value="" disabled>
              Selecione uma coordenação
            </option>
            {coordinations.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-resource`}>Sala</Label>
          <NativeSelect
            id={`${uid}-resource`}
            disabled={!coordinationId}
            aria-invalid={Boolean(errors.resourceId)}
            {...form.register("resourceId")}
          >
            <option value="" disabled>
              {coordinationId ? "Selecione uma sala" : "Selecione uma coordenação primeiro"}
            </option>
            {resources.map((resource) => {
              const blocked = BLOCKED_REASON[resource.operationalStatus];
              return (
                <option key={resource.id} value={resource.id} disabled={resource.operationalStatus !== "AVAILABLE"}>
                  {resource.name}
                  {resource.operationalStatus === "IN_MAINTENANCE" ? " — Em manutenção" : blocked ? " — Quebrada" : ""}
                </option>
              );
            })}
          </NativeSelect>
        </div>
      </div>

      {available && selected && <AvailabilityCalendar key={selected.id} resourceId={selected.id} />}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-start`}>Início</Label>
          <Input
            id={`${uid}-start`}
            type="datetime-local"
            min={minimumStart}
            step={60}
            aria-invalid={Boolean(errors.startsAt)}
            aria-describedby={errors.startsAt ? `${uid}-start-error` : undefined}
            {...form.register("startsAt", {
              onChange: (event: { target: { value: string } }) =>
                form.setValue("endsAt", adjustEnd(event.target.value, form.getValues("endsAt"))),
            })}
          />
          {errors.startsAt && (
            <p id={`${uid}-start-error`} className="text-sm text-destructive">
              {errors.startsAt.message}
            </p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-end`}>Término</Label>
          <Input
            id={`${uid}-end`}
            type="datetime-local"
            min={endMin}
            step={60}
            aria-invalid={Boolean(errors.endsAt)}
            aria-describedby={errors.endsAt ? `${uid}-end-error` : undefined}
            {...form.register("endsAt")}
          />
          {errors.endsAt && (
            <p id={`${uid}-end-error`} className="text-sm text-destructive">
              {errors.endsAt.message}
            </p>
          )}
        </div>
      </div>

      <Button type="submit" disabled={!available || isSubmitting}>
        {isSubmitting ? "Enviando..." : "Enviar solicitação"}
      </Button>
    </form>
  );
}
