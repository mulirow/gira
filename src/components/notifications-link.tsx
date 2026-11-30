import Link from "next/link";
import { countUnreadNotifications } from "@/lib/notifications";

/**
 * Server Component assíncrono: busca o próprio contador no banco.
 * Assim cada página só precisa renderizar <NotificationsLink userId=... />,
 * sem adicionar mais uma consulta ao seu Promise.all.
 */
export default async function NotificationsLink({ userId }: { userId: string }) {
  const unreadCount = await countUnreadNotifications(userId);
  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <Link
      className="notifications-link"
      href="/notifications"
      aria-label={
        unreadCount > 0
          ? `Notificações, ${unreadCount} ${unreadCount === 1 ? "não lida" : "não lidas"}`
          : "Notificações"
      }
    >
      Notificações
      {unreadCount > 0 && (
        <span className="notifications-badge" aria-hidden="true">{badge}</span>
      )}
    </Link>
  );
}
