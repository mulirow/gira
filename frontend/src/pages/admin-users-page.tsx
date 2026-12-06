import { QueryStatus } from "@/components/query-status";
import { useAdmins } from "@/features/admins/api";
import { AdminList } from "@/features/admins/admin-list";
import { AdminSearch } from "@/features/admins/admin-search";

export function AdminUsersPage() {
  const admins = useAdmins();
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Administradores</h1>
      <QueryStatus query={admins} loadingLabel="Carregando administradores" errorTitle="Não foi possível carregar os administradores." />
      {admins.data && <AdminList admins={admins.data} />}
      <AdminSearch />
    </div>
  );
}
