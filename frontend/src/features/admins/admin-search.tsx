import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { candidateSearchSchema, type CandidateSearchValues } from "@/features/coordinations/schemas";
import { errorMessage } from "@/lib/error-message";
import { useClearUserSearch, useGrantAdmin, useUserSearch, type AdminUser } from "./api";

export function AdminSearch() {
  const id = useId();
  const [term, setTerm] = useState<string | null>(null);
  const [target, setTarget] = useState<AdminUser | null>(null);
  const busy = useRef(false);
  const results = useUserSearch(term);
  const clearResults = useClearUserSearch();
  const grant = useGrantAdmin();
  const form = useForm<CandidateSearchValues>({ resolver: zodResolver(candidateSearchSchema), defaultValues: { q: "" } });
  const { errors } = form.formState;

  // Results hold e-mails: they leave the cache when the search closes or the screen unmounts.
  useEffect(() => clearResults, [clearResults]);

  function reset() {
    clearResults();
    setTerm(null);
    form.reset();
  }

  async function confirmGrant() {
    if (!target || busy.current) return;
    busy.current = true;
    try {
      await grant.mutateAsync(target.id);
      toast.success("Usuário agora é administrador.");
      reset();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      busy.current = false;
      setTarget(null);
    }
  }

  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3">
      <h2 id={`${id}-heading`} className="font-semibold">
        Tornar alguém administrador
      </h2>
      <form onSubmit={form.handleSubmit(({ q }) => setTerm(q))} noValidate role="search" aria-label="Buscar usuário" className="space-y-1.5">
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
      {results.isError && (
        <Alert variant="destructive">
          <AlertDescription>{errorMessage(results.error)}</AlertDescription>
        </Alert>
      )}
      {results.data &&
        (results.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum usuário encontrado.</p>
        ) : (
          <ul className="grid gap-2">
            {results.data.map((user) => (
              <li key={user.id} className="flex items-center justify-between gap-2 rounded-lg border p-3">
                <div className="min-w-0 text-sm">
                  <p className="font-medium break-words">{user.name}</p>
                  <p className="break-all text-muted-foreground">{user.email}</p>
                </div>
                {user.isAdmin ? (
                  <Badge variant="secondary">Administrador</Badge>
                ) : (
                  <Button size="sm" aria-label={`Tornar ${user.name} administrador`} disabled={grant.isPending} onClick={() => setTarget(user)}>
                    Tornar administrador
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ))}
      <ConfirmDialog
        open={target !== null}
        onOpenChange={(open) => !open && setTarget(null)}
        title="Tornar administrador?"
        description={`${target?.name ?? ""} poderá gerenciar coordenações, gestores e outros administradores.`}
        confirmLabel="Confirmar"
        isPending={grant.isPending}
        onConfirm={() => void confirmGrant()}
      />
    </section>
  );
}
