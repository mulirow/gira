import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { createQueryClient } from "@/app/providers";
import { server } from "./server";

type User = { id: string; name: string; email: string; image: string | null; isAdmin: boolean; managedCoordinationIds: string[] };

export const me: User = {
  id: "u1",
  name: "Maria Souza",
  email: "maria@example.test",
  image: null,
  isAdmin: false,
  managedCoordinationIds: [],
};

export function mockMe(user: User | null = me) {
  server.use(
    http.get("/api/me", () =>
      user ? HttpResponse.json(user) : HttpResponse.json({ code: "UNAUTHORIZED", message: "Não autenticado" }, { status: 401 }),
    ),
  );
}

export function renderRoutes(routes: RouteObject[], path: string) {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  );
  return { ...utils, router, queryClient };
}
