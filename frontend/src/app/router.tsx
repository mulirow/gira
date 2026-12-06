import { createBrowserRouter, Navigate, type RouteObject } from "react-router";
import { AppLayout } from "@/components/app-layout";
import { RequireRole } from "@/features/auth/require-role";
import { RequireAuth } from "@/features/auth/require-auth";
import { AdminCoordinationsPage } from "@/pages/admin-coordinations-page";
import { AdminUsersPage } from "@/pages/admin-users-page";
import { BookingsPage } from "@/pages/bookings-page";
import { DashboardPage } from "@/pages/dashboard-page";
import { LoginPage } from "@/pages/login-page";
import { ManageResourcesPage } from "@/pages/manage-resources-page";
import { ForgotPasswordPage } from "@/pages/forgot-password-page";
import { ReviewPage } from "@/pages/review-page";
import { NotFoundPage } from "@/pages/not-found-page";
import { ResetPasswordPage } from "@/pages/reset-password-page";
import { ResourcesPage } from "@/pages/resources-page";
import { SignupPage } from "@/pages/signup-page";

export const routes: RouteObject[] = [
  { path: "/", element: <Navigate to="/dashboard" replace /> },
  { path: "/login", element: <LoginPage /> },
  { path: "/signup", element: <SignupPage /> },
  { path: "/forgot-password", element: <ForgotPasswordPage /> },
  { path: "/reset-password", element: <ResetPasswordPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/dashboard", element: <DashboardPage /> },
          { path: "/resources", element: <ResourcesPage /> },
          { path: "/bookings", element: <BookingsPage /> },
          {
            element: <RequireRole role="manager" />,
            children: [
              { path: "/resources/manage", element: <ManageResourcesPage /> },
              { path: "/review", element: <ReviewPage /> },
            ],
          },
          {
            element: <RequireRole role="admin" />,
            children: [
              { path: "/admin/coordinations", element: <AdminCoordinationsPage /> },
              { path: "/admin/users", element: <AdminUsersPage /> },
            ],
          },
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
];

export const router = createBrowserRouter(routes);
