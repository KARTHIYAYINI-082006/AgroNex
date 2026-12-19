import * as React from "react";
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { LogOut, Sprout } from "lucide-react";
import { homeFor, useAuth, type Role } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { AlertsBell } from "@/components/AlertsBell";
import { Loading } from "@/components/ui/misc";

export type MobileTab = { to: string; key: string; icon: React.ReactNode; exact?: boolean };

/** Bottom-navigation, big-touch-target layout for operators and mechanics. */
export function MobileShell({ role, tabs }: { role: Role; tabs: MobileTab[] }) {
  const { t } = useTranslation();
  const { user, loading, logout } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" />;
  if (user.role !== role && user.role !== "owner") return <Navigate to={homeFor(user.role)} />;

  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-card/95 px-3 backdrop-blur">
        <span className="grid size-8 place-items-center rounded-lg bg-primary text-accent"><Sprout className="size-4" /></span>
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate text-sm font-semibold">{user.name}</p>
          <p className="text-xs text-muted-foreground">{t(`roles.${role}`)}</p>
        </div>
        <AlertsBell />
        <LanguageSwitch />
        <button onClick={logout} className="rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label={t("auth.logout")}><LogOut className="size-5" /></button>
      </header>
      <main className="flex-1 p-3 pb-28">
        <Outlet />
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto grid max-w-xl" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((tb) => {
            const active = tb.exact ? path === tb.to : path.startsWith(tb.to);
            return (
              <Link key={tb.to} to={tb.to}
                className={cn("flex flex-col items-center gap-1 py-2.5 text-xs font-medium [&_svg]:size-6", active ? "text-primary" : "text-muted-foreground")}>
                {tb.icon}
                {t(tb.key)}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
