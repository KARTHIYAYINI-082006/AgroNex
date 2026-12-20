import { useTranslation } from "react-i18next";
import { LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { AlertsBell } from "@/components/AlertsBell";

export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");

/** Alerts · language · signed-in user · log out — shared by both app shells. */
export function HeaderActions({ showUser = true, showLogout = true }: { showUser?: boolean; showLogout?: boolean }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  if (!user) return null;
  return (
    <div className="flex items-center gap-1.5">
      <AlertsBell />
      <LanguageSwitch />
      {showUser && (
        <div className="ml-1 hidden items-center gap-2 border-l border-border pl-3 md:flex">
          <span className="grid size-8 place-items-center rounded-xl bg-brand text-[11px] font-bold text-primary-foreground">{initials(user.name)}</span>
          <span className="text-xs leading-tight">
            <span className="block max-w-28 truncate font-medium">{user.name}</span>
            <span className="text-[11px] text-muted-foreground">{t(`roles.${user.role}`)}</span>
          </span>
        </div>
      )}
      {showLogout && (
        <button onClick={logout} title={t("auth.logout")} aria-label={t("auth.logout")}
          className="grid size-10 place-items-center rounded-xl text-muted-foreground transition hover:bg-destructive-soft hover:text-destructive cursor-pointer sm:size-9">
          <LogOut className="size-[18px]" />
        </button>
      )}
    </div>
  );
}
