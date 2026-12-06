import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Coordination } from "./api";

type CoordinationListProps = { coordinations: Coordination[]; selectedId: string | undefined };

export function CoordinationList({ coordinations, selectedId }: CoordinationListProps) {
  return (
    <nav aria-label="Coordenações cadastradas">
      <ul className="grid gap-2">
        {coordinations.map((coordination) => (
          <li key={coordination.id}>
            <Link
              to={{ search: new URLSearchParams({ coordinationId: coordination.id }).toString() }}
              aria-current={coordination.id === selectedId ? "page" : undefined}
              className={cn(
                "flex flex-col gap-1 rounded-lg border p-3 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none",
                coordination.id === selectedId && "border-foreground bg-accent",
              )}
            >
              <span className="flex items-start justify-between gap-2">
                <span className="min-w-0 font-medium break-words">{coordination.name}</span>
                <Badge variant={coordination.isActive ? "secondary" : "outline"}>
                  {coordination.isActive ? "Ativa" : "Arquivada"}
                </Badge>
              </span>
              <span className="text-xs text-muted-foreground">
                {coordination.resourceCount} {coordination.resourceCount === 1 ? "sala" : "salas"} ·{" "}
                {coordination.managers.length} {coordination.managers.length === 1 ? "gestor" : "gestores"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
