import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { AppLayout } from "@/components/app-layout";
import { RequireRole } from "@/features/auth/require-role";
import { RequireAuth } from "@/features/auth/require-auth";
import { AdminCoordinationsPage } from "@/pages/admin-coordinations-page";
import { DashboardPage } from "@/pages/dashboard-page";
import { LoginPage } from "@/pages/login-page";
import { ManageResourcesPage } from "@/pages/manage-resources-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { ResourcesPage } from "@/pages/resources-page";

export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/dashboard" replace /> },
  { path: "/login", element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/dashboard", element: <DashboardPage /> },
          { path: "/resources", element: <ResourcesPage /> },
          {
            element: <RequireRole role="manager" />,
            children: [{ path: "/resources/manage", element: <ManageResourcesPage /> }],
          },
          {
            element: <RequireRole role="admin" />,
            children: [{ path: "/admin/coordinations", element: <AdminCoordinationsPage /> }],
          },
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
