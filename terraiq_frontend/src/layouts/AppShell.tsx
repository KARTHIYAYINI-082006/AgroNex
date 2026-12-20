import * as React from "react";
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import {
  BarChart3, CalendarRange, ChevronRight, ClipboardList, FileText, Fuel, Inbox, LayoutDashboard, ListOrdered, LogOut, Menu,
  MessageSquare, Search, Settings, ShieldCheck, Tractor, Users, Wallet, Wrench, X, Package, Landmark, CalendarClock,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { homeFor, useAuth, type Role, type User } from "@/lib/auth";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Logo, LogoMark } from "@/components/Logo";
import { CommandPalette } from "@/components/CommandPalette";
import { Loading } from "@/components/ui/misc";
import { HeaderActions, initials } from "./HeaderActions";

type NavItem = { to: string; key: string; icon: React.ReactNode; roles: Role[]; badge?: "requests" | "breakdowns" };
type Section = { section: string; items: NavItem[] };

const NAV: Section[] = [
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

const OWNER_ONLY = ["/app/dashboard", "/app/reports", "/app/finance", "/app/masters", "/app/audit", "/app/settings"];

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
  const [menu, setMenu] = React.useState(false);
  const [palette, setPalette] = React.useState(false);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const counters = useCounters(!!user && (user.role === "owner" || user.role === "staff"));
  React.useEffect(() => setMenu(false), [path]);

  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" />;
  if (user.role !== "owner" && user.role !== "staff") return <Navigate to={homeFor(user.role)} />;
  if (user.role === "staff" && OWNER_ONLY.some((p) => path.startsWith(p))) return <Navigate to="/app/requests" />;

  const sections = NAV.map((sec) => ({ ...sec, items: sec.items.filter((i) => i.roles.includes(user.role)) })).filter((sec) => sec.items.length);
  const isActive = (to: string) => path === to || path.startsWith(to + "/");
  const activeSection = sections.find((sec) => sec.items.some((i) => isActive(i.to))) ?? sections[0]!;
  const activeItem = activeSection.items.find((i) => isActive(i.to));
  const countOf = (i: NavItem) => (i.badge === "requests" ? counters.data?.open_requests : i.badge === "breakdowns" ? counters.data?.open_breakdowns : 0) ?? 0;
  const paletteItems = sections.flatMap((sec) => sec.items.map((i) => ({ to: i.to, label: t(i.key), section: t(sec.section), icon: i.icon })));

  const sidebar = (layoutId: string) => (
    <SidebarBody sections={sections} isActive={isActive} countOf={countOf} user={user} onLogout={logout} layoutId={layoutId} />
  );

  return (
    <div className="min-h-full lg:pl-[264px] print:pl-0">
      {/* Desktop sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-[264px] lg:block">{sidebar("side-desktop")}</aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {menu && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div className="absolute inset-0 bg-forest/50 backdrop-blur-[2px]" onClick={() => setMenu(false)}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} />
            <motion.aside className="absolute inset-y-0 left-0 w-[86vw] max-w-[300px] shadow-2xl"
              initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ type: "spring", bounce: 0, duration: 0.35 }}>
              {sidebar("side-mobile")}
              <button className="absolute top-4 right-3 grid size-9 place-items-center rounded-full text-white/70 hover:bg-white/10 hover:text-white" onClick={() => setMenu(false)} aria-label={t("common.close")}><X className="size-4" /></button>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <header className="no-print glass sticky top-0 z-20 border-b border-border/80">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-2 px-3 sm:px-6">
          <button className="grid size-10 place-items-center rounded-xl text-foreground/80 hover:bg-muted lg:hidden" onClick={() => setMenu(true)} aria-label={t("common.menu")}><Menu className="size-5" /></button>
          <Link to="/" className="lg:hidden" aria-label="TerraIQ"><LogoMark className="size-8" /></Link>
          <nav aria-label="breadcrumb" className="ml-1 hidden min-w-0 items-center gap-1.5 text-[13px] sm:flex">
            <span className="text-muted-foreground">{t(activeSection.section)}</span>
            {activeItem && <>
              <ChevronRight className="size-3.5 text-muted-foreground/60" />
              <span className="flex items-center gap-1.5 truncate font-medium [&_svg]:size-3.5 [&_svg]:text-primary">{activeItem.icon}{t(activeItem.key)}</span>
            </>}
          </nav>
          <div className="flex-1" />
          <button onClick={() => setPalette(true)} aria-label={t("nav.search_pages")}
            className="group flex h-10 items-center gap-2 rounded-xl border border-border bg-card px-3 text-[13px] text-muted-foreground shadow-[0_1px_2px_rgb(22_32_26/0.04)] transition hover:border-primary/30 hover:text-foreground cursor-pointer sm:h-9 lg:w-64">
            <Search className="size-4 transition-colors group-hover:text-primary" />
            <span className="hidden flex-1 text-left lg:block">{t("nav.search_pages")}</span>
            <kbd className="hidden rounded-md border border-border bg-muted px-1.5 font-mono text-[10px] lg:block">Ctrl K</kbd>
          </button>
          <HeaderActions showUser={false} showLogout={false} />
        </div>
      </header>

      <CommandPalette items={paletteItems} open={palette} onOpenChange={setPalette} />
      <main className="print-full mx-auto w-full max-w-[1400px] px-3 py-5 sm:px-6 sm:py-7">
        <motion.div key={path} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}

function SidebarBody({ sections, isActive, countOf, user, onLogout, layoutId }: {
  sections: Section[]; isActive: (to: string) => boolean; countOf: (i: NavItem) => number; user: User; onLogout: () => void; layoutId: string;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-forest text-white">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-furrows-light opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_45%)]" />
      <div aria-hidden className="pointer-events-none absolute -top-24 -right-20 size-64 rounded-full bg-sun/20 blur-3xl" />
      <div className="relative px-5 pt-5 pb-4">
        <Link to="/"><Logo tone="light" sub={t("app.business")} /></Link>
      </div>
      <nav className="relative flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:rgb(255_255_255/0.15)_transparent]">
        {sections.map((sec) => (
          <div key={sec.section} className="mt-4 first:mt-1">
            <p className="mb-1 px-3 text-[10px] font-semibold tracking-[0.16em] text-white/40 uppercase">{t(sec.section)}</p>
            <ul className="grid gap-0.5">
              {sec.items.map((i) => {
                const on = isActive(i.to);
                const count = countOf(i);
                return (
                  <li key={i.to}>
                    <Link to={i.to} aria-current={on ? "page" : undefined}
                      className={cn("group relative flex items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors [&_svg]:size-[18px]",
                        on ? "text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white")}>
                      {on && (
                        <motion.span layoutId={layoutId} className="absolute inset-0 rounded-xl bg-white/[0.11] ring-1 ring-white/10" transition={{ type: "spring", bounce: 0.15, duration: 0.4 }}>
                          <span className="absolute top-2 bottom-2 -left-3 w-1 rounded-r-full bg-sun" />
                        </motion.span>
                      )}
                      <span className={cn("relative transition-transform duration-200 group-hover:scale-110", on && "text-sun")}>{i.icon}</span>
                      <span className="relative flex-1 truncate">{t(i.key)}</span>
                      {count > 0 && <span className="relative min-w-5 rounded-full bg-sun px-1.5 text-center font-mono text-[10px] leading-5 font-bold text-ink">{count}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="relative m-3 flex items-center gap-3 rounded-2xl bg-white/[0.07] p-2.5 ring-1 ring-white/10">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sun to-[#e08a3a] text-xs font-bold text-ink">{initials(user.name)}</span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[13px] font-semibold">{user.name}</span>
          <span className="text-[11px] text-white/55">{t(`roles.${user.role}`)}</span>
        </span>
        <button onClick={onLogout} title={t("auth.logout")} aria-label={t("auth.logout")}
          className="grid size-9 place-items-center rounded-xl text-white/60 transition hover:bg-white/10 hover:text-white cursor-pointer">
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}
