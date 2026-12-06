import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, client, type Json } from "@/api/client";
import type { paths } from "@/api/schema";
import { useMe } from "@/features/auth/use-me";
import { idSchema } from "@/lib/schemas";

export type Coordination = Json<paths["/api/admin/coordinations"]["get"]["responses"][200]>[number];
export type Candidate = Json<
  paths["/api/admin/coordinations/{coordinationId}/manager-candidates"]["get"]["responses"][200]
>[number];

export const NAME_TAKEN_MESSAGE = "Já existe uma coordenação com esse nome.";

export function isNameTakenError(error: unknown): boolean {
  return error instanceof ApiError && error.code.endsWith("NAME_TAKEN");
}

const candidatesKey = (coordinationId: string) => ["admin", "coordinations", coordinationId, "candidates"] as const;

export function useCoordinations() {
  const me = useMe();
  return useQuery({
    queryKey: ["admin", "coordinations"],
    enabled: me.data?.isAdmin === true,
    queryFn: async () => {
      const { data } = await client.GET("/api/admin/coordinations");
      return data as Coordination[];
    },
  });
}

// Only runs once the admin submits a valid term; `term` never reaches the browser URL.
export function useManagerCandidates(coordinationId: string, term: string | null) {
  return useQuery({
    queryKey: [...candidatesKey(coordinationId), term],
    enabled: term !== null,
    gcTime: 0,
    queryFn: async () => {
      const { data } = await client.GET("/api/admin/coordinations/{coordinationId}/manager-candidates", {
        params: { path: { coordinationId: idSchema.parse(coordinationId) }, query: { q: term ?? "" } },
      });
      return data as Candidate[];
    },
  });
}

// Candidate results carry e-mails: drop them when the search closes or the coordination changes.
export function useClearCandidates(coordinationId: string) {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.removeQueries({ queryKey: candidatesKey(coordinationId) }),
    [queryClient, coordinationId],
  );
}

function useAdminMutation<TVariables, TResult = unknown>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  { refreshesMe = false }: { refreshesMe?: boolean } = {},
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        // Candidate results are not refetched: the search closes (and clears them) after assigning.
        queryClient.invalidateQueries({ queryKey: ["admin"], predicate: (query) => query.queryKey[3] !== "candidates" }),
        queryClient.invalidateQueries({ queryKey: ["resources"] }),
        refreshesMe ? queryClient.invalidateQueries({ queryKey: ["me"] }) : undefined,
      ]);
    },
  });
}

const path = (coordinationId: string) => ({ coordinationId: idSchema.parse(coordinationId) });

export function useCreateCoordination() {
  return useAdminMutation(async (name: string) => {
    const { data } = await client.POST("/api/admin/coordinations", { body: { name } });
    return data as Coordination;
  });
}

export function useRenameCoordination(coordinationId: string) {
  return useAdminMutation(async (name: string) => {
    await client.PATCH("/api/admin/coordinations/{coordinationId}", { params: { path: path(coordinationId) }, body: { name } });
  });
}

export function useArchiveCoordination(coordinationId: string) {
  return useAdminMutation(async () => {
    await client.POST("/api/admin/coordinations/{coordinationId}/archive", { params: { path: path(coordinationId) } });
  });
}

export function useRestoreCoordination(coordinationId: string) {
  return useAdminMutation(async () => {
    await client.POST("/api/admin/coordinations/{coordinationId}/restore", { params: { path: path(coordinationId) } });
  });
}

export function useDeleteCoordination(coordinationId: string) {
  return useAdminMutation(async () => {
    await client.DELETE("/api/admin/coordinations/{coordinationId}", { params: { path: path(coordinationId) } });
  });
}

export function useAssignManager(coordinationId: string) {
  return useAdminMutation(
    async (userId: string) => {
      await client.PUT("/api/admin/coordinations/{coordinationId}/managers/{userId}", {
        params: { path: { ...path(coordinationId), userId: idSchema.parse(userId) } },
      });
    },
    { refreshesMe: true },
  );
}

export function useRevokeManager(coordinationId: string) {
  return useAdminMutation(
    async (userId: string) => {
      await client.DELETE("/api/admin/coordinations/{coordinationId}/managers/{userId}", {
        params: { path: { ...path(coordinationId), userId: idSchema.parse(userId) } },
      });
    },
    { refreshesMe: true },
  );
}
