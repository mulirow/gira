import { QueryStatus } from "@/components/query-status";
import { Button } from "@/components/ui/button";
import { CatalogFiltersForm } from "@/features/resources/catalog-filters";
import { CatalogList } from "@/features/resources/catalog-list";
import { useCatalogFilters } from "@/features/resources/use-catalog-filters";

export function ResourcesPage() {
  const { catalog, filters, changeFilters } = useCatalogFilters();
  const { data } = catalog;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Catálogo de salas</h1>
      <QueryStatus query={catalog} loadingLabel="Carregando salas" errorTitle="Não foi possível carregar as salas." />
      {data && (
        <>
          <CatalogFiltersForm coordinations={data.coordinations} value={filters} onChange={changeFilters} />
          {data.coordinations.length === 0 ? (
            <div role="status" className="rounded-lg border p-6">
              <h2 className="font-semibold">Nenhuma sala cadastrada por enquanto</h2>
              <p className="text-sm text-muted-foreground">
                Quando novas salas estiverem disponíveis, elas aparecerão aqui.
              </p>
            </div>
          ) : data.resources.length === 0 ? (
            <div role="status" className="space-y-3 rounded-lg border p-6">
              <h2 className="font-semibold">Nenhuma sala encontrada</h2>
              <p className="text-sm text-muted-foreground">
                Altere os filtros para ver salas de outras coordenações ou condições operacionais.
              </p>
              <Button variant="outline" onClick={() => changeFilters({})}>
                Limpar filtros
              </Button>
            </div>
          ) : (
            <CatalogList data={data} />
          )}
        </>
      )}
    </div>
  );
}
