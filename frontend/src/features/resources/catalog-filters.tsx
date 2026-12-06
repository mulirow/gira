import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Button } from "@/components/ui/button";
import type { CatalogFilters } from "./schemas";
import { operationalStatusSchema } from "./schemas";
import { STATUS_OPTIONS } from "./status-labels";

type CatalogFiltersProps = {
  coordinations: { id: string; name: string }[];
  value: CatalogFilters;
  onChange: (value: CatalogFilters) => void;
};

export function CatalogFiltersForm({ coordinations, value, onChange }: CatalogFiltersProps) {
  const hasFilter = Boolean(value.coordinationId ?? value.operationalStatus);

  return (
    <form
      aria-label="Filtrar salas"
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="space-y-1.5">
        <Label htmlFor="filter-coordination">Coordenação</Label>
        <NativeSelect
          id="filter-coordination"
          value={value.coordinationId ?? "all"}
          onChange={(event) =>
            onChange({ ...value, coordinationId: event.target.value === "all" ? undefined : event.target.value })
          }
        >
          <option value="all">Todas as coordenações</option>
          {coordinations.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="filter-status">Condição operacional</Label>
        <NativeSelect
          id="filter-status"
          value={value.operationalStatus ?? "all"}
          onChange={(event) => {
            const parsed = operationalStatusSchema.safeParse(event.target.value);
            onChange({ ...value, operationalStatus: parsed.success ? parsed.data : undefined });
          }}
        >
          <option value="all">Todas as condições</option>
          {STATUS_OPTIONS.map(([status, label]) => (
            <option key={status} value={status}>
              {label}
            </option>
          ))}
        </NativeSelect>
      </div>
      {hasFilter && (
        <Button type="button" variant="outline" onClick={() => onChange({})}>
          Limpar
        </Button>
      )}
    </form>
  );
}
