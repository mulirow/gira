import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useMe } from "@/features/auth/use-me";

export function DashboardPage() {
  const { data: me } = useMe();
  const firstName = me?.name.split(" ")[0] ?? "";

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Olá, {firstName}</h1>
      <Card>
        <CardHeader>
          <CardTitle>Salas e reservas em breve</CardTitle>
          <CardDescription>Estamos preparando as telas de salas e reservas.</CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          Por enquanto, você já está conectado com sua conta institucional.
        </CardContent>
      </Card>
    </div>
  );
}
