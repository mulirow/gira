import { MenuIcon } from "lucide-react";
import { useState } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDropAdminDataWithoutRole } from "@/features/admins/api";
import { SignOutButton } from "@/features/auth/sign-out-button";
import { useMe } from "@/features/auth/use-me";

const LINK_CLASS =
  "rounded-sm px-2 py-2 text-sm font-medium text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-[current=page]:text-foreground";

type NavItem = { to: string; label: string };

function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  return items.map((item) => (
    <NavLink key={item.to} to={item.to} className={LINK_CLASS} onClick={onNavigate}>
      {item.label}
    </NavLink>
  ));
}

export function AppLayout() {
  const { data: me } = useMe();
  // Admin data (e-mails) must not outlive the role, whichever screen the person is on.
  useDropAdminDataWithoutRole();
  const [menuOpen, setMenuOpen] = useState(false);
  if (!me) return null;

  const items: NavItem[] = [
    { to: "/dashboard", label: "Painel" },
    { to: "/resources", label: "Salas" },
    { to: "/bookings", label: "Reservas" },
    ...(me.managedCoordinationIds.length > 0
      ? [
          { to: "/review", label: "Analisar solicitações" },
          { to: "/resources/manage", label: "Gerenciar salas" },
        ]
      : []),
    ...(me.isAdmin
      ? [
          { to: "/admin/coordinations", label: "Coordenações" },
          { to: "/admin/users", label: "Administradores" },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-4 px-4">
          <Link to="/dashboard" className="rounded-sm text-lg font-bold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            gira<span aria-hidden="true">.</span>
            <span className="sr-only">Gira, ir para o painel</span>
          </Link>
          <nav aria-label="Principal" className="hidden flex-1 items-center gap-1 md:flex">
            <NavLinks items={items} />
          </nav>
          <div className="flex-1 md:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="sm">
                  <MenuIcon aria-hidden="true" />
                  Menu
                </Button>
              </SheetTrigger>
              <SheetContent>
                <SheetTitle>Menu</SheetTitle>
                <SheetDescription className="sr-only">Navegação principal</SheetDescription>
                <nav aria-label="Principal (celular)" className="flex flex-col gap-1">
                  <NavLinks items={items} onNavigate={() => setMenuOpen(false)} />
                </nav>
              </SheetContent>
            </Sheet>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Menu do usuário"
              className="rounded-full focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <Avatar>
                {me.image && <AvatarImage src={me.image} alt="" referrerPolicy="no-referrer" />}
                <AvatarFallback>{me.name.charAt(0).toUpperCase()}</AvatarFallback>
              </Avatar>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuLabel>
                <span className="block truncate">{me.name}</span>
                <span className="block truncate text-xs font-normal text-muted-foreground">{me.email}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild onSelect={(event) => event.preventDefault()}>
                <SignOutButton className="w-full justify-start" />
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <main className="mx-auto w-full max-w-5xl p-4">
        <Outlet />
      </main>
    </div>
  );
}
