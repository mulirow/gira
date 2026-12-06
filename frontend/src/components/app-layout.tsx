import { Link, NavLink, Outlet } from "react-router";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SignOutButton } from "@/features/auth/sign-out-button";
import { useMe } from "@/features/auth/use-me";

export function AppLayout() {
  const { data: me } = useMe();
  if (!me) return null;

  return (
    <div className="min-h-screen">
      <header className="border-b">
        <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-4 px-4">
          <Link to="/dashboard" className="rounded-sm text-lg font-bold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none">
            gira<span aria-hidden="true">.</span>
            <span className="sr-only">Gira, ir para o painel</span>
          </Link>
          <nav aria-label="Principal" className="flex-1">
            <NavLink
              to="/dashboard"
              className="rounded-sm px-2 py-1 text-sm font-medium text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none aria-[current=page]:text-foreground"
            >
              Painel
            </NavLink>
          </nav>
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
