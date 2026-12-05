import { headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import SignOutButton from "@/components/sign-out-button";
import { auth } from "@/lib/auth";
import { isAdminUser } from "@/lib/admin";
import { prisma } from "@/lib/prisma";
import {
  markAllNotificationsAsRead,
  markNotificationAsRead,
  openNotification,
} from "./actions";

const statusContent = {
  PENDING: { label: "Pendente", headline: "Sua solicitação está pendente" },
  APPROVED: { label: "Aprovada", headline: "Sua reserva foi aprovada" },
  REJECTED: { label: "Recusada", headline: "Sua solicitação foi recusada" },
  CANCELED: { label: "Cancelada", headline: "Sua reserva foi cancelada" },
};

const pageSize = 50;
const notificationDate = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Recife",
});

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const session = await auth.api.getSession({ headers: await headers() });

  if (!session) {
    redirect("/login");
  }

  const requestedPage = Number((await searchParams).page ?? 1);
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 10_000_000
    ? requestedPage
    : 1;
  const [entries, unreadCount, managerAssignment, isAdmin] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: session.user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    }),
    prisma.notification.count({ where: { userId: session.user.id, readAt: null } }),
    prisma.coordinationManager.findFirst({
      where: { managerId: session.user.id },
      select: { coordinationId: true },
    }),
    isAdminUser(session.user.id),
  ]);

  const notifications = entries.slice(0, pageSize);

  return (
    <main className="dashboard-page notifications-page">
      <header className="dashboard-header">
        <Link className="wordmark" href="/">gira<span>.</span></Link>
        <nav className="resources-navigation" aria-label="Navegação principal">
          <Link href="/dashboard">Painel</Link>
          <Link href="/resources">Recursos</Link>
          <Link href="/bookings">Agendamentos</Link>
          {managerAssignment && <Link href="/review">Analisar solicitações</Link>}
          {isAdmin && <Link href="/admin/spaces">Gerenciar coordenações</Link>}
          <SignOutButton />
        </nav>
      </header>

      <section className="notifications-workspace" aria-labelledby="notifications-heading">
        <div className="resource-catalog-heading">
          <h1 id="notifications-heading">Notificações</h1>
          <div className="notifications-heading-actions">
            <p className="resource-count" aria-live="polite">
              {unreadCount === 0
                ? "Nenhuma não lida"
                : `${unreadCount} ${unreadCount === 1 ? "não lida" : "não lidas"}`}
            </p>
            {unreadCount > 0 && (
              <form action={markAllNotificationsAsRead}>
                <button className="notification-secondary-button" type="submit">
                  Marcar todas como lidas
                </button>
              </form>
            )}
          </div>
        </div>

        {notifications.length === 0 ? (
          <div className="resource-empty" role="status">
            <h2>{page === 1 ? "Nenhuma notificação" : "Nenhuma notificação nesta página"}</h2>
            <p>Avisaremos aqui quando um gestor aprovar, recusar ou cancelar uma reserva.</p>
          </div>
        ) : (
          <ul className="notification-list">
            {notifications.map((notification) => {
              const isUnread = notification.readAt === null;
              const content = statusContent[notification.status];

              return (
                <li
                  className={`notification-item ${isUnread ? "is-unread" : ""}`}
                  key={notification.id}
                >
                  <div className="notification-item-heading">
                    <div>
                      {isUnread && <span className="notification-unread-tag">Não lida</span>}
                      <h2>{content.headline}</h2>
                    </div>
                    <span className={`booking-state is-${notification.status.toLowerCase()}`}>
                      {content.label}
                    </span>
                  </div>

                  <dl className="notification-details">
                    <div>
                      <dt>Recurso</dt>
                      <dd>
                        {notification.resourceName} <span>({notification.resourceLocation})</span>
                      </dd>
                    </div>
                    <div>
                      <dt>Horário solicitado</dt>
                      <dd>
                        {notificationDate.format(notification.startsAt)} – {notificationDate.format(notification.endsAt)}
                      </dd>
                    </div>
                    {notification.reason && (
                      <div className="notification-reason">
                        <dt>Motivo</dt>
                        <dd>{notification.reason}</dd>
                      </div>
                    )}
                  </dl>

                  <div className="notification-footer">
                    <time dateTime={notification.createdAt.toISOString()}>
                      Recebida em {notificationDate.format(notification.createdAt)}
                    </time>
                    <div className="notification-actions">
                      <form action={openNotification}>
                        <input type="hidden" name="notificationId" value={notification.id} />
                        <button className="notification-secondary-button" type="submit">
                          Ver minhas solicitações
                        </button>
                      </form>
                      {isUnread && (
                        <form action={markNotificationAsRead}>
                          <input type="hidden" name="notificationId" value={notification.id} />
                          <button className="notification-primary-button" type="submit">
                            Marcar como lida
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {(page > 1 || entries.length > pageSize) && (
          <nav className="notification-actions" aria-label="Paginação de notificações">
            {page > 1 && (
              <Link className="notification-secondary-button" href={`/notifications?page=${page - 1}`}>
                Página anterior
              </Link>
            )}
            {entries.length > pageSize && (
              <Link className="notification-secondary-button" href={`/notifications?page=${page + 1}`}>
                Próxima página
              </Link>
            )}
          </nav>
        )}
      </section>
    </main>
  );
}
