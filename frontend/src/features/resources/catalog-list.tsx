import { Badge } from "@/components/ui/badge";
import type { CatalogResource, CatalogResponse } from "./api";
import { BLOCKED_REASON, countLabel, STATUS_LABELS } from "./status-labels";

function ResourceCard({ resource }: { resource: CatalogResource }) {
  const blockedReason = BLOCKED_REASON[resource.operationalStatus];

  return (
    <li className="rounded-lg border p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 font-medium break-words">{resource.name}</h3>
        <Badge variant={blockedReason ? "destructive" : "secondary"}>{STATUS_LABELS[resource.operationalStatus]}</Badge>
      </div>
      <p className="mt-2 text-sm whitespace-pre-line text-muted-foreground">{resource.description}</p>
      {blockedReason && (
        <p className="mt-2 text-sm text-destructive">
          Novas reservas bloqueadas enquanto a sala estiver {blockedReason}.
        </p>
      )}
    </li>
  );
}

export function CatalogList({ data }: { data: CatalogResponse }) {
  const groups = data.coordinations
    .map((coordination) => ({
      coordination,
      resources: data.resources.filter((resource) => resource.coordinationId === coordination.id),
    }))
    .filter((group) => group.resources.length > 0);

  return (
    <div className="space-y-8">
      {groups.map(({ coordination, resources }) => (
        <section key={coordination.id} aria-labelledby={`coordination-${coordination.id}`}>
          <h2 id={`coordination-${coordination.id}`} className="mb-3 flex flex-wrap items-baseline gap-2 text-lg font-semibold">
            <span className="break-words">{coordination.name}</span>
            <span className="text-sm font-normal text-muted-foreground">{countLabel(resources.length)}</span>
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {resources.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
