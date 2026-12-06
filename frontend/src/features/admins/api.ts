import { useCallback, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { client, type Json } from "@/api/client";
import type { paths } from "@/api/schema";
import { ME_KEY, useMe } from "@/features/auth/use-me";
import { idSchema } from "@/lib/schemas";

export type AdminUser = Json<paths["/api/admin/users/admins"]["get"]["responses"][200]>[number];

const ADMINS_KEY = ["admin", "users", "admins"] as const;
const SEARCH_KEY = ["admin", "users", "search"] as const;

// Admin data holds e-mails: it leaves the cache as soon as the session stops being admin.
export function useDropAdminDataWithoutRole() {
  const me = useMe();
  const queryClient = useQueryClient();
  const lostRole = me.data !== undefined && me.data?.isAdmin !== true;
  useEffect(() => {
    if (lostRole) queryClient.removeQueries({ queryKey: ["admin"] });
  }, [lostRole, queryClient]);
}

export function useAdmins() {
  const me = useMe();
  return useQuery({
    queryKey: ADMINS_KEY,
    enabled: me.data?.isAdmin === true,
    queryFn: async () => {
      const { data } = await client.GET("/api/admin/users/admins");
      return data as AdminUser[];
    },
  });
}

// Only runs once a valid term is submitted; the term never reaches the browser URL and results are not kept.
export function useUserSearch(term: string | null) {
  return useQuery({
    queryKey: [...SEARCH_KEY, term],
    enabled: term !== null,
    gcTime: 0,
    queryFn: async () => {
      const { data } = await client.GET("/api/admin/users", { params: { query: { q: term ?? "" } } });
      return data as AdminUser[];
    },
  });
}

export function useClearUserSearch() {
  const queryClient = useQueryClient();
  return useCallback(() => queryClient.removeQueries({ queryKey: SEARCH_KEY }), [queryClient]);
}

function useAdminChange(mutationFn: (userId: string) => Promise<AdminUser>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      // The search closes after a change; only the admin list and the session are refetched.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ADMINS_KEY }),
        queryClient.invalidateQueries({ queryKey: ME_KEY }),
      ]);
    },
  });
}

export function useGrantAdmin() {
  return useAdminChange(async (userId) => {
    const { data } = await client.PUT("/api/admin/users/{userId}/admin", { params: { path: { userId: idSchema.parse(userId) } } });
    return data as AdminUser;
  });
}

export function useRevokeAdmin() {
  return useAdminChange(async (userId) => {
    const { data } = await client.DELETE("/api/admin/users/{userId}/admin", { params: { path: { userId: idSchema.parse(userId) } } });
    return data as AdminUser;
  });
}
