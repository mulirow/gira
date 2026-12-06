import type { UseQueryResult } from "@tanstack/react-query";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

type QueryStatusProps = {
  query: Pick<UseQueryResult, "isPending" | "isError" | "refetch">;
  loadingLabel: string;
  errorTitle: string;
};

// Loading skeleton or error alert with retry; renders nothing once the query has data.
export function QueryStatus({ query, loadingLabel, errorTitle }: QueryStatusProps) {
  if (query.isPending) {
    return (
      <div role="status" aria-label={loadingLabel} className="space-y-3">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (query.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{errorTitle}</AlertTitle>
        <AlertDescription>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            Tentar novamente
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return null;
}
