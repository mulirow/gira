import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import { ME_KEY } from "@/features/auth/use-me";

export function createQueryClient() {
  const queryClient: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (error) => handleError(error) }),
    mutationCache: new MutationCache({ onError: (error) => handleError(error) }),
  });

  // A 401 drops everything but the session query, which then resolves to anonymous and leads to /login.
  function handleError(error: unknown) {
    if (!(error instanceof ApiError) || error.status !== 401) return;
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  }

  return queryClient;
}

const queryClient = createQueryClient();

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
