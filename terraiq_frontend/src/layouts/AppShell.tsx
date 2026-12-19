import * as React from "react";
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  BarChart3, CalendarRange, ClipboardList, FileText, Fuel, Inbox, LayoutDashboard, ListOrdered, LogOut, Menu,
  MessageSquare, Settings, ShieldCheck, Sprout, Tractor, Users, Wallet, Wrench, X, Package, Landmark, CalendarClock,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { homeFor, useAuth, type Role } from "@/lib/auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { AlertsBell } from "@/components/AlertsBell";
import { Loading } from "@/components/ui/misc";

type NavItem = { to: string; key: string; icon: React.ReactNode; roles: Role[]; badge?: "requests" | "breakdowns" };

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "nav.section_overview",
    items: [
      { to: "/app/dashboard", key: "nav.dashboard", icon: <LayoutDashboard />, roles: ["owner"] },
      { to: "/app/reports", key: "nav.reports", icon: <BarChart3 />, roles: ["owner"] },
    ],
  },
  {
    section: "nav.section_bookings",
    items: [
      { to: "/app/requests", key: "nav.requests", icon: <Inbox />, roles: ["owner", "staff"], badge: "requests" },
      { to: "/app/queue", key: "nav.queue", icon: <ListOrdered />, roles: ["owner", "staff"] },
      { to: "/app/board", key: "nav.board", icon: <CalendarRange />, roles: ["owner", "staff"] },
      { to: "/app/bookings", key: "nav.bookings", icon: <ClipboardList />, roles: ["owner", "staff"] },
      { to: "/app/farmers", key: "nav.farmers", icon: <Users />, roles: ["owner", "staff"] },
      { to: "/app/tools", key: "nav.tools", icon: <Package />, roles: ["owner", "staff"] },
    ],
  },
  {
    section: "nav.section_money",
    items: [
      { to: "/app/billing", key: "nav.billing", icon: <FileText />, roles: ["owner", "staff"] },
      { to: "/app/dues", key: "nav.dues", icon: <Wallet />, roles: ["owner", "staff"] },
      { to: "/app/finance", key: "nav.finance", icon: <Landmark />, roles: ["owner"] },
    ],
  },
  {
    section: "nav.section_fleet",
    items: [
      { to: "/app/maintenance", key: "nav.maintenance", icon: <Wrench />, roles: ["owner", "staff"], badge: "breakdowns" },
      { to: "/app/diesel", key: "nav.diesel", icon: <Fuel />, roles: ["owner", "staff"] },
      { to: "/app/availability", key: "nav.availability", icon: <CalendarClock />, roles: ["owner", "staff"] },
    ],
  },
  {
    section: "nav.section_admin",
    items: [
      { to: "/app/outbox", key: "nav.outbox", icon: <MessageSquare />, roles: ["owner", "staff"] },
      { to: "/app/masters", key: "nav.masters", icon: <Tractor />, roles: ["owner"] },
      { to: "/app/audit", key: "nav.audit", icon: <ShieldCheck />, roles: ["owner"] },
      { to: "/app/settings", key: "nav.settings", icon: <Settings />, roles: ["owner"] },
    ],
  },
];

export const OWNER_ONLY = ["/app/dashboard", "/app/reports", "/app/finance", "/app/masters", "/app/audit", "/app/settings"];

function useCounters(enabled: boolean) {
  return useQuery({
    queryKey: ["counters"],
    queryFn: () => api<{ open_requests: number; open_breakdowns: number }>("/counters"),
    enabled,
    refetchInterval: 60_000,
  });
}

export function AppShell() {
  const { t } = useTranslation();
  const { user, loading, logout } = useAuth();
  const [open, setOpen] = React.useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const counters = useCounters(!!user && (user.role === "owner" || user.role === "staff"));
  React.useEffect(() => setOpen(false), [path]);

  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "owner" && user.role !== "staff") return <Navigate to={homeFor(user.role)} />;
  if (user.role === "staff" && OWNER_ONLY.some((p) => path.startsWith(p))) return <Navigate to="/app/requests" />;

  const sidebar = (
    <nav className="flex h-full flex-col gap-4 overflow-y-auto p-3">
      <Link to="/" className="flex items-center gap-2 px-2 py-1">
        <span className="grid size-9 place-items-center rounded-lg bg-primary text-accent"><Sprout className="size-5" /></span>
        <span>
          <span className="block font-semibold leading-tight">TerraIQ</span>
          <span className="block text-xs text-muted-foreground">{t("app.business")}</span>
        </span>
      </Link>
      {NAV.map((sec) => {
        const items = sec.items.filter((i) => i.roles.includes(user.role));
        if (!items.length) return null;
        return (
          <div key={sec.section}>
            <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{t(sec.section)}</p>
            {items.map((i) => {
              const active = path === i.to || path.startsWith(i.to + "/");
              const count = i.badge === "requests" ? counters.data?.open_requests : i.badge === "breakdowns" ? counters.data?.open_breakdowns : 0;
              return (
                <Link key={i.to} to={i.to}
                  className={cn("flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm [&_svg]:size-4",
                    active ? "bg-primary-soft font-medium text-primary" : "text-foreground/80 hover:bg-muted")}>
                  {i.icon}
                  <span className="flex-1">{t(i.key)}</span>
                  {!!count && <span className="rounded-full bg-destructive px-1.5 text-[11px] font-semibold text-white">{count}</span>}
                </Link>
              );
            })}
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="flex min-h-full">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 border-r border-border bg-card lg:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-64 bg-card shadow-xl">
            <button className="absolute right-2 top-3 rounded p-1 hover:bg-muted" onClick={() => setOpen(false)} aria-label={t("common.close")}><X className="size-5" /></button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/90 px-3 backdrop-blur sm:px-5">
          <button className="rounded p-1.5 hover:bg-muted lg:hidden" onClick={() => setOpen(true)} aria-label={t("common.menu")}><Menu className="size-5" /></button>
          <div className="flex-1" />
          <AlertsBell />
          <LanguageSwitch />
          <div className="hidden text-right text-xs sm:block">
            <p className="font-medium">{user.name}</p>
            <p className="text-muted-foreground">{t(`roles.${user.role}`)}</p>
          </div>
          <button onClick={logout} className="rounded-lg p-2 text-muted-foreground hover:bg-muted" title={t("auth.logout")} aria-label={t("auth.logout")}>
            <LogOut className="size-4" />
          </button>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-3 sm:p-5">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
