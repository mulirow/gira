import { useQuery } from "@tanstack/react-query";
import { ApiError, client } from "@/api/client";

export const ME_KEY = ["me"] as const;

async function fetchMe() {
  try {
    const { data } = await client.GET("/api/me");
    return data ?? null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: fetchMe,
    retry: (failureCount, error) =>
      !(error instanceof ApiError && error.status < 500) && failureCount < 1,
  });
}
