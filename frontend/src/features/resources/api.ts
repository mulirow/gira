import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, client, type Json } from "@/api/client";
import type { paths } from "@/api/schema";
import { useMe } from "@/features/auth/use-me";
import { idSchema } from "@/lib/schemas";
import type { CatalogFilters, OperationalStatus, ResourceCreateValues, ResourceDetailsValues } from "./schemas";

export type CatalogResponse = Json<paths["/api/resources"]["get"]["responses"][200]>;
export type CatalogResource = CatalogResponse["resources"][number];
export type ManagedGroup = Json<paths["/api/resources/managed"]["get"]["responses"][200]>[number];
export type Resource = ManagedGroup["resources"][number];

export const NAME_TAKEN_MESSAGE = "Já existe uma sala com esse nome nesta coordenação.";

export function isNameTakenError(error: unknown): boolean {
  return error instanceof ApiError && error.code === "RESOURCE_NAME_TAKEN";
}

export function useCatalog(filters: CatalogFilters) {
  return useQuery({
    queryKey: ["resources", "catalog", filters],
    queryFn: async () => {
      const { data } = await client.GET("/api/resources", { params: { query: filters } });
      return data as CatalogResponse;
    },
  });
}

export function useManagedResources() {
  const me = useMe();
  const isManager = (me.data?.managedCoordinationIds.length ?? 0) > 0;
  return useQuery({
    queryKey: ["resources", "managed"],
    enabled: isManager,
    queryFn: async () => {
      const { data } = await client.GET("/api/resources/managed");
      return data as ManagedGroup[];
    },
  });
}

function useResourceMutation<TVariables>(mutationFn: (variables: TVariables) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["resources"] }),
  });
}

export function useCreateResource() {
  return useResourceMutation(async (body: ResourceCreateValues & { coordinationId: string }) => {
    await client.POST("/api/resources", { body: { ...body, coordinationId: idSchema.parse(body.coordinationId) } });
  });
}

export function useUpdateResource(resourceId: string) {
  return useResourceMutation(async (body: ResourceDetailsValues) => {
    await client.PATCH("/api/resources/{resourceId}", {
      params: { path: { resourceId: idSchema.parse(resourceId) } },
      body,
    });
  });
}

export function useUpdateResourceStatus(resourceId: string) {
  return useResourceMutation(async (operationalStatus: OperationalStatus) => {
    await client.PATCH("/api/resources/{resourceId}/status", {
      params: { path: { resourceId: idSchema.parse(resourceId) } },
      body: { operationalStatus },
    });
  });
}

export function useDeleteResource(resourceId: string) {
  return useResourceMutation(async () => {
    await client.DELETE("/api/resources/{resourceId}", {
      params: { path: { resourceId: idSchema.parse(resourceId) } },
    });
  });
}
