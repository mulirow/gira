import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ApiError } from "@/api/client";
import { Toaster } from "@/components/ui/sonner";
import { ME_KEY } from "@/features/auth/use-me";

export function createQueryClient() {
  const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
      // A 4xx will not change by repeating it (and every 403 is an audit log entry).
      queries: { retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1 },
      mutations: { retry: false },
    },
    queryCache: new QueryCache({ onError: (error) => handleError(error) }),
    mutationCache: new MutationCache({ onError: (error) => handleError(error) }),
  });

  // A 401 drops everything but the session query, which then resolves to anonymous and leads to /login.
  function handleError(error: unknown) {
    if (!(error instanceof ApiError)) return;
    // A 403 may mean a revoked role: refetch the session so navigation adjusts.
    if (error.status === 403) {
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      // Requester name and e-mail must not outlive the manager role.
      queryClient.removeQueries({ queryKey: ["bookings", "review"] });
    }
    if (error.status !== 401) return;
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== ME_KEY[0] });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
  }

  return queryClient;
}

const queryClient = createQueryClient();

export function Providers({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={queryClient}>
      {children}
      <Toaster />
    </QueryClientProvider>;
}
