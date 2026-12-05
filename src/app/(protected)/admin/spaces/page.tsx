import Link from "next/link";
import NotificationsLink from "@/components/notifications-link";
import SignOutButton from "@/components/sign-out-button";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import {
  archiveCoordination,
  assignCoordinationManager,
  createCoordination,
  deleteCoordination,
  restoreCoordination,
  revokeCoordinationManager,
  updateCoordination,
} from "./actions";

type AdminCoordinationsPageProps = {
  searchParams: Promise<{ coordinationId?: string; q?: string; result?: string }>;
};

const feedback: Record<string, string> = {
  created: "Coordenação criada.",
  updated: "Coordenação atualizada.",
  archived: "Coordenação arquivada. O histórico foi preservado.",
  restored: "Coordenação restaurada.",
  deleted: "Coordenação e recursos sem reservas excluídos.",
  "manager-assigned": "Gerente atribuído à coordenação.",
  "manager-revoked": "Acesso de gerente removido para esta coordenação.",
  "has-bookings": "A coordenação só pode ser arquivada quando as solicitações pendentes e as reservas em andamento ou futuras forem resolvidas.",
  "space-has-bookings": "Os recursos desta coordenação têm histórico de reservas. Use o arquivamento para preservar os registros.",
  "invalid-name": "O nome deve ter entre 2 e 100 caracteres.",
  "name-taken": "Já existe uma coordenação com esse nome.",
  unavailable: "A alteração não pôde ser concluída. Atualize a página e tente novamente.",
};

export default async function AdminCoordinationsPage({ searchParams }: AdminCoordinationsPageProps) {
  const session = await requireAdmin();
  const params = await searchParams;
  const query = params.q?.trim() ?? "";

  const coordinations = await prisma.coordination.findMany({
    include: {
      managerAssignments: {
        include: { manager: { select: { id: true, name: true, email: true } } },
        orderBy: { assignedAt: "asc" },
      },
      _count: { select: { resources: true } },
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });
  const selectedCoordination = coordinations.find((coordination) => coordination.id === params.coordinationId)
    ?? coordinations.find((coordination) => coordination.isActive)
    ?? coordinations[0];
  const candidates = selectedCoordination?.isActive && query.length >= 2
    ? await prisma.user.findMany({
        where: {
          managedCoordinations: { none: { coordinationId: selectedCoordination.id } },
          OR: [
            { name: { contains: query, mode: "insensitive" } },
            { email: { contains: query, mode: "insensitive" } },
          ],
        },
        select: { id: true, name: true, email: true },
        orderBy: { name: "asc" },
        take: 10,
      })
    : [];

  return (
    <main className="dashboard-page admin-spaces-page">
      <header className="dashboard-header">
        <Link className="wordmark" href="/">gira<span>.</span></Link>
        <nav className="resources-navigation" aria-label="Navegação principal">
          <Link href="/dashboard">Painel</Link>
          <Link href="/resources">Recursos</Link>
          <NotificationsLink userId={session.user.id} />
          <SignOutButton />
        </nav>
      </header>

      <section className="admin-spaces-workspace" aria-labelledby="admin-spaces-heading">
        <div className="resource-catalog-heading">
          <div>
            <p className="eyebrow">Administração</p>
            <h1 id="admin-spaces-heading">Coordenações e gerentes</h1>
          </div>
        </div>

        {params.result && feedback[params.result] && (
          <p className={`admin-feedback ${params.result === "has-bookings" || params.result === "space-has-bookings" || params.result === "invalid-name" || params.result === "name-taken" || params.result === "unavailable" ? "is-error" : "is-success"}`} role="status">
            {feedback[params.result]}
          </p>
        )}

        <form className="admin-create-space" action={createCoordination}>
          <label htmlFor="new-space-name">Nome da coordenação</label>
          <div>
            <input id="new-space-name" name="name" maxLength={100} required />
            <button type="submit">Criar coordenação</button>
          </div>
        </form>

        <div className="admin-space-layout">
          <nav className="admin-space-list" aria-label="Coordenações cadastradas">
            <h2>Coordenações</h2>
            {coordinations.length === 0 ? (
              <p>Nenhuma coordenação cadastrada.</p>
            ) : (
              <ul>
                {coordinations.map((coordination) => (
                  <li key={coordination.id}>
                    <Link
                      href={`/admin/spaces?coordinationId=${encodeURIComponent(coordination.id)}`}
                      aria-current={coordination.id === selectedCoordination?.id ? "page" : undefined}
                      className={`${coordination.id === selectedCoordination?.id ? "is-selected" : ""} ${coordination.isActive ? "" : "is-archived"}`}
                    >
                      <span>{coordination.name}</span>
                      <small>{coordination.isActive ? `${coordination._count.resources} recursos` : "Arquivada"}</small>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </nav>

          {selectedCoordination ? (
            <section className="admin-space-detail" aria-labelledby="selected-space-heading">
              <div className="admin-space-title">
                <div>
                  <p className="eyebrow">{selectedCoordination.isActive ? "Coordenação ativa" : "Coordenação arquivada"}</p>
                  <h2 id="selected-space-heading">{selectedCoordination.name}</h2>
                </div>
                <span className="resource-count">{selectedCoordination._count.resources} recursos</span>
              </div>

              {selectedCoordination.isActive ? (
                <>
              <form className="admin-edit-space" action={updateCoordination}>
                <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                <label htmlFor="edit-space-name">Nome da coordenação</label>
                <div>
                  <input id="edit-space-name" name="name" defaultValue={selectedCoordination.name} maxLength={100} required />
                  <button type="submit">Salvar</button>
                </div>
              </form>

              <section className="admin-manager-section" aria-labelledby="manager-list-heading">
                <div className="admin-section-heading">
                  <h3 id="manager-list-heading">Gerentes desta coordenação</h3>
                  <span>{selectedCoordination.managerAssignments.length}</span>
                </div>
                {selectedCoordination.managerAssignments.length === 0 ? (
                  <p className="admin-empty">Nenhum gerente atribuído.</p>
                ) : (
                  <ul className="admin-manager-list">
                    {selectedCoordination.managerAssignments.map(({ manager }) => (
                      <li key={manager.id}>
                        <div><strong>{manager.name}</strong><span>{manager.email}</span></div>
                        <form action={revokeCoordinationManager}>
                          <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                          <input type="hidden" name="managerId" value={manager.id} />
                          <button type="submit" aria-label={`Remover ${manager.name} desta coordenação`}>Remover</button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className="admin-manager-search" aria-labelledby="manager-search-heading">
                <h3 id="manager-search-heading">Atribuir gerente</h3>
                <form action="/admin/spaces" className="admin-search-form">
                  <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                  <label htmlFor="user-search">Buscar usuário por nome ou e-mail</label>
                  <div>
                    <input id="user-search" name="q" type="search" defaultValue={query} minLength={2} />
                    <button type="submit">Buscar</button>
                  </div>
                </form>
                {query.length >= 2 && (
                  candidates.length === 0 ? (
                    <p className="admin-empty">Nenhum usuário disponível encontrado.</p>
                  ) : (
                    <ul className="admin-candidate-list">
                      {candidates.map((user) => (
                        <li key={user.id}>
                          <div><strong>{user.name}</strong><span>{user.email}</span></div>
                          <form action={assignCoordinationManager}>
                            <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                            <input type="hidden" name="managerId" value={user.id} />
                            <button type="submit" aria-label={`Atribuir ${user.name} como gerente`}>Atribuir</button>
                          </form>
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </section>
              <details className="admin-archive-space">
                <summary>Arquivar coordenação</summary>
                <p>O arquivamento retira os recursos do catálogo de reservas e preserva o histórico. Resolva as solicitações pendentes e as reservas futuras ou em andamento antes de arquivar.</p>
                <form action={archiveCoordination}>
                  <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                  <button type="submit">Confirmar arquivamento</button>
                </form>
              </details>
                </>
              ) : (
                <form action={restoreCoordination}>
                  <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                  <button className="admin-restore-button" type="submit">Restaurar coordenação</button>
                </form>
              )}
              <details className="admin-delete-space">
                <summary>Excluir coordenação permanentemente</summary>
                <p>A exclusão remove a coordenação e seus recursos. Ela só é permitida quando todos os recursos estão sem histórico de reservas.</p>
                <form action={deleteCoordination}>
                  <input type="hidden" name="coordinationId" value={selectedCoordination.id} />
                  <button type="submit">Confirmar exclusão permanente</button>
                </form>
              </details>
            </section>
          ) : (
            <div className="resource-empty" role="status">
              <h2>Crie a primeira coordenação</h2>
              <p>Depois, você poderá encontrar usuários e atribuí-los como gerentes.</p>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
