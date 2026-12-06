import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/error-message";
import { useAssignManager, useClearCandidates, useManagerCandidates } from "./api";
import { candidateSearchSchema, type CandidateSearchValues } from "./schemas";

export function ManagerSearch({ coordinationId }: { coordinationId: string }) {
  const id = useId();
  const [term, setTerm] = useState<string | null>(null);
  const candidates = useManagerCandidates(coordinationId, term);
  const clearCandidates = useClearCandidates(coordinationId);
  const assign = useAssignManager(coordinationId);
  const form = useForm<CandidateSearchValues>({
    resolver: zodResolver(candidateSearchSchema),
    defaultValues: { q: "" },
  });
  const { errors } = form.formState;

  // Results hold e-mails: they leave the cache when the search closes or the coordination changes.
  useEffect(() => clearCandidates, [clearCandidates]);

  function reset() {
    clearCandidates();
    setTerm(null);
    form.reset();
  }

  async function assignManager(userId: string) {
    try {
      await assign.mutateAsync(userId);
      toast.success("Gestor atribuído à coordenação.");
      reset();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3">
      <h3 id={`${id}-heading`} className="font-medium">
        Atribuir gestor
      </h3>
      <form
        onSubmit={form.handleSubmit(({ q }) => setTerm(q))}
        noValidate
        role="search"
        aria-label="Buscar usuário"
        className="space-y-1.5"
      >
        <Label htmlFor={id}>Buscar usuário por nome ou e-mail</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={id}
            type="search"
            autoComplete="off"
            aria-invalid={Boolean(errors.q)}
            aria-describedby={errors.q ? `${id}-error` : undefined}
            {...form.register("q")}
          />
          <Button type="submit" variant="secondary">
            Buscar
          </Button>
          {term !== null && (
            <Button type="button" variant="ghost" onClick={reset}>
              Limpar busca
            </Button>
          )}
        </div>
        {errors.q && (
          <p id={`${id}-error`} className="text-sm text-destructive">
            {errors.q.message}
          </p>
        )}
      </form>
      {candidates.isError && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(candidates.error)}</AlertDescription>
        </Alert>
      )}
      {candidates.data &&
        (candidates.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum usuário disponível encontrado.</p>
        ) : (
          <ul className="grid gap-2">
            {candidates.data.map((user) => (
              <li key={user.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{user.name}</p>
                  <p className="break-all text-muted-foreground">{user.email}</p>
                </div>
                <Button
                  size="sm"
                  aria-label={`Atribuir ${user.name} como gestor`}
                  disabled={assign.isPending}
                  onClick={() => void assignManager(user.id)}
                >
                  Atribuir
                </Button>
              </li>
            ))}
          </ul>
        ))}
    </section>
  );
}
