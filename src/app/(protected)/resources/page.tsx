import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import NotificationsLink from "@/components/notifications-link";
import SignOutButton from "@/components/sign-out-button";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/admin";
import { prisma } from "@/lib/prisma";

type ResourcesPageProps = {
  searchParams: Promise<{ coordinationId?: string; operationalStatus?: string }>;
};

export default async function ResourcesPage({ searchParams }: ResourcesPageProps) {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  const params = await searchParams;
  const selectedCoordinationId = params.coordinationId ?? "all";
  const selectedOperationalStatus = ["AVAILABLE", "IN_MAINTENANCE", "BROKEN"].includes(params.operationalStatus ?? "")
    ? params.operationalStatus
    : "all";
  const [coordinations, managerAssignments, isAdmin] = await Promise.all([
    prisma.coordination.findMany({
      where: { isActive: true, resources: { some: {} } },
      select: {
        id: true,
        name: true,
        resources: {
          where: {
            ...(selectedCoordinationId !== "all" ? { coordinationId: selectedCoordinationId } : {}),
            ...(selectedOperationalStatus !== "all"
              ? { operationalStatus: selectedOperationalStatus as "AVAILABLE" | "IN_MAINTENANCE" | "BROKEN" }
              : {}),
          },
          select: { id: true, name: true, description: true, operationalStatus: true },
          orderBy: { name: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
    prisma.coordinationManager.findMany({
      where: { managerId: session.user.id, coordination: { isActive: true } },
      select: { coordination: { select: { id: true, name: true } } },
    }),
    isAdminUser(session.user.id),
  ]);

  const matchingCoordinations = coordinations.filter(({ resources }) => resources.length > 0);
  const resourceCount = matchingCoordinations.reduce((count, { resources }) => count + resources.length, 0);
  return (
    <main className="dashboard-page resources-page">
      <header className="dashboard-header">
        <Link className="wordmark" href="/">gira<span>.</span></Link>
        <nav className="resources-navigation" aria-label="Navegação principal">
          <Link href="/dashboard">Painel</Link>
          <Link href="/bookings">Agendamentos</Link>
          {managerAssignments.length > 0 && <Link href="/review">Analisar solicitações</Link>}
          {isAdmin && <Link href="/admin/spaces">Gerenciar coordenações</Link>}
          <NotificationsLink userId={session.user.id} />
          <SignOutButton />
        </nav>
      </header>

      <section className="resource-catalog" aria-labelledby="resource-heading">
        <div className="resource-catalog-heading">
          <div>
            <p className="eyebrow">Infraestrutura acadêmica</p>
            <h1 id="resource-heading">Catálogo de recursos</h1>
          </div>
          <div className="resource-catalog-actions">
            <p className="resource-count" aria-live="polite">
              {resourceCount} {resourceCount === 1 ? "recurso" : "recursos"}
            </p>
            {managerAssignments.length > 0 && (
              <Link className="resource-manage-link" href="/resources/manage">
                Gerenciar recursos
              </Link>
            )}
          </div>
        </div>

        <form className="resource-filters" action="/resources" aria-label="Filtrar recursos">
          <label htmlFor="resource-coordination">
            Coordenação
            <select id="resource-coordination" name="coordinationId" defaultValue={selectedCoordinationId}>
              <option value="all">Todas as coordenações</option>
              {coordinations.map(({ id, name }) => (
                <option key={id} value={id}>{name}</option>
              ))}
            </select>
          </label>
          <label htmlFor="resource-operational-status">
            Condição operacional
            <select id="resource-operational-status" name="operationalStatus" defaultValue={selectedOperationalStatus}>
              <option value="all">Todas as condições</option>
              <option value="AVAILABLE">Disponível</option>
              <option value="IN_MAINTENANCE">Em manutenção</option>
              <option value="BROKEN">Quebrado</option>
            </select>
          </label>
          <button type="submit">Aplicar filtros</button>
          <Link className="resource-filter-reset" href="/resources">Limpar</Link>
        </form>

        {coordinations.length === 0 ? (
          <div className="resource-empty" role="status">
            <h2>Nenhum recurso cadastrado por enquanto</h2>
            <p>Quando novos espaços e equipamentos estiverem disponíveis, eles aparecerão aqui.</p>
          </div>
        ) : resourceCount === 0 ? (
          <div className="resource-empty" role="status">
            <h2>Nenhum recurso encontrado</h2>
            <p>Altere os filtros para ver recursos de outras coordenações ou condições operacionais.</p>
          </div>
        ) : (
          <div className="resource-location-groups">
            {matchingCoordinations.map(({ id, name, resources }) => (
              <section key={id} aria-labelledby={`coordination-heading-${id}`}>
                <h2 id={`coordination-heading-${id}`} className="resource-location-heading">
                  <span>{name}</span>
                  <span className="resource-count">
                    {resources.length} {resources.length === 1 ? "recurso" : "recursos"}
                  </span>
                </h2>
                <ul className="resource-grid">
                  {resources.map((resource) => {
                    const unavailableForBooking = resource.operationalStatus !== "AVAILABLE";
                    const statusLabel = resource.operationalStatus === "IN_MAINTENANCE"
                      ? "Em manutenção"
                      : resource.operationalStatus === "BROKEN"
                        ? "Quebrado"
                        : "Disponível";

                    return (
                    <li className="resource-item" key={resource.id}>
                      <article className={unavailableForBooking ? "is-operationally-unavailable" : ""}>
                        <div className="resource-item-heading">
                          <h3>{resource.name}</h3>
                          <span className={`resource-status is-${resource.operationalStatus.toLowerCase().replaceAll("_", "-")}`}>
                            {statusLabel}
                          </span>
                        </div>
                        <p className="resource-description">{resource.description}</p>
                        {unavailableForBooking && (
                          <p className="resource-condition-warning">
                            Novas reservas bloqueadas enquanto o recurso estiver {resource.operationalStatus === "BROKEN" ? "quebrado" : "em manutenção"}.
                          </p>
                        )}
                      </article>
                    </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
