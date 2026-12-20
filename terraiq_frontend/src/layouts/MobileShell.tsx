import * as React from "react";
import { Link, Navigate, Outlet, useRouterState } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { homeFor, useAuth, type Role } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { LogoMark } from "@/components/Logo";
import { Loading } from "@/components/ui/misc";
import { HeaderActions } from "./HeaderActions";

export type MobileTab = { to: string; key: string; icon: React.ReactNode; exact?: boolean };

/** Docked bottom-navigation, big-touch-target layout for operators and mechanics. */
export function MobileShell({ role, tabs }: { role: Role; tabs: MobileTab[] }) {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const path = useRouterState({ select: (s) => s.location.pathname });
  if (loading) return <Loading />;
  if (!user) return <Navigate to="/login" />;
  if (user.role !== role && user.role !== "owner") return <Navigate to={homeFor(user.role)} />;

  return (
    <div className="mx-auto flex min-h-full max-w-xl flex-col">
      <header className="glass sticky top-0 z-30 border-b border-border/80">
        <div className="flex h-16 items-center gap-3 px-4">
          <LogoMark className="size-9" />
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[15px] font-semibold">{user.name}</p>
            <span className="mt-0.5 inline-block rounded-full bg-primary-soft px-2 py-px text-[11px] font-semibold text-primary">{t(`roles.${role}`)}</span>
          </div>
          <HeaderActions showUser={false} />
        </div>
      </header>
      <main className="flex-1 px-4 pt-4 pb-32">
        <motion.div key={path} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
          <Outlet />
        </motion.div>
      </main>
      <nav className="fixed inset-x-0 bottom-0 z-30 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto grid max-w-xl gap-1 rounded-[22px] border border-border bg-card/95 p-1.5 shadow-lift backdrop-blur-xl"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((tb) => {
            const active = tb.exact ? path === tb.to : path.startsWith(tb.to);
            return (
              <Link key={tb.to} to={tb.to} aria-current={active ? "page" : undefined}
                className={cn("relative flex min-h-14 flex-col items-center justify-center gap-1 rounded-2xl px-1 text-[11.5px] font-semibold transition-colors [&_svg]:size-[22px]",
                  active ? "text-primary-foreground" : "text-muted-foreground active:bg-muted")}>
                {active && <motion.span layoutId="mobile-tab" className="absolute inset-0 rounded-2xl bg-brand shadow-glow" transition={{ type: "spring", bounce: 0.2, duration: 0.45 }} />}
                <span className="relative">{tb.icon}</span>
                <span className="relative max-w-full truncate">{t(tb.key)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
