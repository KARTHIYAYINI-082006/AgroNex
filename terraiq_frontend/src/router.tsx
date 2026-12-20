import * as React from "react";
import { createRootRoute, createRoute, createRouter, Navigate, Outlet } from "@tanstack/react-router";
import { ClipboardList, Fuel, AlertOctagon, Wrench, Gauge, Package, NotebookPen } from "lucide-react";
import { Toaster } from "sonner";
import { homeFor, useAuth } from "@/lib/auth";
import { AppShell } from "@/layouts/AppShell";
import { MobileShell } from "@/layouts/MobileShell";
import { Loading } from "@/components/ui/misc";
import AuthPage from "@/pages/Login";
import { APP_PAGES, OP_PAGES, MECH_PAGES, PUBLIC_PAGES } from "@/pages/registry";

const rootRoute = createRootRoute({
  component: () => (
    <>
      <Outlet />
      <Toaster richColors theme="light" position="top-center" closeButton toastOptions={{ className: "!rounded-2xl !shadow-lift !font-sans" }} />
    </>
  ),
  notFoundComponent: () => <Navigate to="/" />,
});

function Home() {
  const { user, loading } = useAuth();
  if (loading) return <Loading />;
  return user ? <Navigate to={homeFor(user.role)} /> : <LandingPage />;
}

const lazyEl = (C: React.ComponentType) => () => (
  <React.Suspense fallback={<Loading />}><C /></React.Suspense>
);
const LandingPage = lazyEl(React.lazy(() => import("@/pages/Landing")));

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Home });
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login", component: () => <AuthPage mode="signin" /> });
const signupRoute = createRoute({ getParentRoute: () => rootRoute, path: "/signup", component: () => <AuthPage mode="signup" /> });

const appRoute = createRoute({ getParentRoute: () => rootRoute, path: "/app", component: AppShell });
const appChildren = Object.entries(APP_PAGES).map(([path, C]) =>
  createRoute({ getParentRoute: () => appRoute, path, component: lazyEl(C) }));

const opRoute = createRoute({
  getParentRoute: () => rootRoute, path: "/op",
  component: () => (
    <MobileShell role="operator" tabs={[
      { to: "/op", key: "op.tab_jobs", icon: <ClipboardList />, exact: true },
      { to: "/op/diesel", key: "op.tab_diesel", icon: <Fuel /> },
      { to: "/op/breakdown", key: "op.tab_breakdown", icon: <AlertOctagon /> },
    ]} />
  ),
});
const opChildren = Object.entries(OP_PAGES).map(([path, C]) =>
  createRoute({ getParentRoute: () => opRoute, path, component: lazyEl(C) }));

const mechRoute = createRoute({
  getParentRoute: () => rootRoute, path: "/mech",
  component: () => (
    <MobileShell role="mechanic" tabs={[
      { to: "/mech", key: "mech.tab_alerts", icon: <Wrench />, exact: true },
      { to: "/mech/service", key: "mech.tab_service", icon: <Gauge /> },
      { to: "/mech/log", key: "mech.tab_log", icon: <NotebookPen /> },
      { to: "/mech/parts", key: "mech.tab_parts", icon: <Package /> },
    ]} />
  ),
});
const mechChildren = Object.entries(MECH_PAGES).map(([path, C]) =>
  createRoute({ getParentRoute: () => mechRoute, path, component: lazyEl(C) }));

const publicChildren = Object.entries(PUBLIC_PAGES).map(([path, C]) =>
  createRoute({ getParentRoute: () => rootRoute, path, component: lazyEl(C) }));

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  signupRoute,
  appRoute.addChildren(appChildren),
  opRoute.addChildren(opChildren),
  mechRoute.addChildren(mechChildren),
  ...publicChildren,
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });
