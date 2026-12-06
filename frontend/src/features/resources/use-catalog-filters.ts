import { useEffect } from "react";
import { useSearchParams } from "react-router";
import { useCatalog } from "./api";
import { parseCatalogFilters, type CatalogFilters } from "./schemas";

// Catalog filters live in the URL; invalid values are ignored and never sent to the backend.
export function useCatalogFilters() {
  const [params, setParams] = useSearchParams();
  const filters = parseCatalogFilters(params);
  const catalog = useCatalog(filters);

  function changeFilters(next: CatalogFilters) {
    const search = new URLSearchParams();
    if (next.coordinationId) search.set("coordinationId", next.coordinationId);
    if (next.operationalStatus) search.set("operationalStatus", next.operationalStatus);
    setParams(search);
  }

  // A well-formed id that is not in the list means "all": drop it from the URL.
  const { data } = catalog;
  const unknownCoordination = Boolean(
    data && filters.coordinationId && !data.coordinations.some(({ id }) => id === filters.coordinationId),
  );
  useEffect(() => {
    if (!unknownCoordination) return;
    const search = new URLSearchParams(params);
    search.delete("coordinationId");
    setParams(search, { replace: true });
  }, [unknownCoordination, params, setParams]);

  const effectiveFilters: CatalogFilters = {
    ...filters,
    coordinationId: unknownCoordination ? undefined : filters.coordinationId,
  };

  return { catalog, filters: effectiveFilters, changeFilters };
}
