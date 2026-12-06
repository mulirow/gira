import { zodResolver } from "@hookform/resolvers/zod";
import { useId, useRef, useState } from "react";
import { Controller, useFieldArray, useForm, useFormState, useWatch, type Control } from "react-hook-form";
import { toast } from "sonner";
import { QueryStatus } from "@/components/query-status";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useCatalog, type CatalogResponse } from "@/features/resources/api";
import { BLOCKED_REASON } from "@/features/resources/status-labels";
import { ApiError } from "@/api/client";
import { errorMessage } from "@/lib/error-message";
import { idSchema } from "@/lib/schemas";
import { useRequestBooking } from "./api";
import { AvailabilityCalendar } from "./availability-calendar";
import { EMPTY_RANGE, rangeDays, type DayRange } from "./date-range";
import { formatDayTitle } from "./format";
import { bookingRequestSchema, type BookingRequestValues } from "./schemas";
import { maskTime, normalizeTime, toIso } from "./time-of-day";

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

// Server errors tied to one day of the period; the day comes from the client's own period, never from the response text.
function dayErrorFor(error: unknown, dates: string[]): { date: string; message: string } | null {
  if (!(error instanceof ApiError)) return null;
  const { code, details } = error;
  if (code === "BOOKING_CONFLICT" && details?.day && dates.includes(details.day)) {
    return { date: details.day, message: `Já existe uma reserva neste horário em ${formatDayTitle(details.day)}` };
  }
  const date = details?.dayIndex === undefined ? undefined : dates[details.dayIndex];
  return date ? { date, message: errorMessage(error) } : null;
}

function BookingRequestFields({ coordinations, initial }: FieldsProps) {
  const uid = useId();
  const [coordinationId, setCoordinationId] = useState(initial?.coordinationId ?? "");
  const [serverError, setServerError] = useState("");
  const [dayErrors, setDayErrors] = useState<Record<string, string>>({});
  const [range, setRange] = useState<DayRange>(EMPTY_RANGE);
  const sending = useRef(false);
  const request = useRequestBooking();
  const form = useForm<BookingRequestValues>({
    resolver: zodResolver(bookingRequestSchema),
    defaultValues: { resourceId: initial?.resourceId ?? "", days: [] },
  });
  const { fields, replace } = useFieldArray({ control: form.control, name: "days" });
  const { errors, isSubmitting } = form.formState;
  const resourceId = useWatch({ control: form.control, name: "resourceId" });

  const resources = coordinations.find(({ id }) => id === coordinationId)?.resources ?? [];
  const selected = resources.find(({ id }) => id === resourceId);
  const available = selected?.operationalStatus === "AVAILABLE";

  // Changing room, period or clearing dates drops the per-day server errors (they belong to the old context).
  function clearServerErrors() {
    setServerError("");
    setDayErrors({});
  }

  function changeRange(next: DayRange) {
    clearServerErrors();
    setRange(next);
    const current = form.getValues("days");
    replace(rangeDays(next).map((date) => current.find((day) => day.date === date) ?? { date, start: "", end: "" }));
  }

  const onSubmit = form.handleSubmit(async (values) => {
    clearServerErrors();
    const days = values.days.map((day) => ({ startsAt: toIso(day.date, day.start), endsAt: toIso(day.date, day.end) }));
    const payload = days.flatMap((day) => (day.startsAt && day.endsAt ? [{ startsAt: day.startsAt, endsAt: day.endsAt }] : []));
    if (payload.length !== days.length) return;
    try {
      await request.mutateAsync({ resourceId: values.resourceId, days: payload });
      toast.success("Solicitação enviada com sucesso");
      setRange(EMPTY_RANGE);
      form.reset({ resourceId: values.resourceId, days: [] });
    } catch (error) {
      const dayError = dayErrorFor(error, values.days.map((day) => day.date));
      if (dayError) setDayErrors({ [dayError.date]: dayError.message });
      else setServerError(errorMessage(error));
    }
  });

  // Enter in a time field must not send again while a request is pending.
  async function submitOnce(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    sending.current = true;
    try {
      await onSubmit(event);
    } finally {
      sending.current = false;
    }
  }

  const periodError = errors.days?.root?.message ?? errors.days?.message;

  return (
    <form onSubmit={submitOnce} noValidate aria-label="Solicitar reserva" className="space-y-4">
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
              clearServerErrors();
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
            {...form.register("resourceId", { onChange: clearServerErrors })}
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

      {available && selected && <AvailabilityCalendar key={selected.id} resourceId={selected.id} range={range} onRangeChange={changeRange} />}
      {periodError && (
        <p role="alert" className="text-sm text-destructive">
          {periodError}
        </p>
      )}

      {fields.map((field, index) => (
        <DayTimes key={field.id} control={form.control} index={index} date={field.date} serverError={dayErrors[field.date]} />
      ))}

      <Button type="submit" disabled={!available || isSubmitting}>
        {isSubmitting ? "Enviando..." : "Enviar solicitação"}
      </Button>
    </form>
  );
}

type DayTimesProps = {
  control: Control<BookingRequestValues>;
  index: number;
  date: string;
  serverError: string | undefined;
};

// Start and end of one day, typed as HH:mm (24h). The end may be 24:00 (midnight of the next day).
function DayTimes({ control, index, date, serverError }: DayTimesProps) {
  const uid = useId();
  const title = formatDayTitle(date);
  const { errors } = useFormState({ control, name: `days.${index}` });
  const dayErrors = errors.days?.[index];
  return (
    <fieldset className="space-y-2 rounded-lg border p-4">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        {(["start", "end"] as const).map((name) => {
          const label = name === "start" ? "Início" : "Término";
          const error = dayErrors?.[name]?.message;
          return (
            <div className="space-y-1.5" key={name}>
              <Label htmlFor={`${uid}-${name}`}>{`${label} em ${title}`}</Label>
              <Controller
                control={control}
                name={`days.${index}.${name}`}
                render={({ field }) => (
                  <Input
                    id={`${uid}-${name}`}
                    inputMode="numeric"
                    placeholder="HH:mm"
                    maxLength={5}
                    autoComplete="off"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? `${uid}-${name}-error` : undefined}
                    name={field.name}
                    ref={field.ref}
                    value={field.value}
                    onChange={(event) => field.onChange(maskTime(event.target.value))}
                    onBlur={() => {
                      field.onChange(normalizeTime(field.value));
                      field.onBlur();
                    }}
                  />
                )}
              />
              {error && (
                <p id={`${uid}-${name}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {serverError && (
        <p role="alert" className="text-sm text-destructive">
          {serverError}
        </p>
      )}
    </fieldset>
  );
}
