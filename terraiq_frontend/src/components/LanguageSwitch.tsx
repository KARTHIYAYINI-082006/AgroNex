import * as React from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { changeLanguage, useAuth } from "@/lib/auth";
import { setLang, type Lang } from "@/lib/i18n";

/** "EN | हिंदी" switch shown on every screen. `local` = don't sync to server (public pages). */
export function LanguageSwitch({ local = false, className, onChange, tone = "default" }: {
  local?: boolean; className?: string; onChange?: (l: Lang) => void; tone?: "default" | "light";
}) {
  const { i18n, t } = useTranslation();
  const auth = useAuthSafe();
  const id = React.useId();
  const pick = (l: Lang) => {
    if (local) setLang(l);
    else void changeLanguage(l, !!auth?.user);
    onChange?.(l);
  };
  const light = tone === "light";
  return (
    <div role="group" aria-label={t("common.language")}
      className={cn("inline-flex h-10 items-center rounded-xl border p-1 text-xs font-semibold sm:h-9", light ? "border-white/15 bg-white/10" : "border-border bg-card", className)}>
      {(["en", "hi"] as const).map((l) => {
        const on = i18n.language === l;
        return (
          <button key={l} type="button" onClick={() => pick(l)} aria-pressed={on}
            className={cn("relative h-full rounded-lg px-2.5 transition-colors cursor-pointer",
              on ? (light ? "text-ink" : "text-primary-foreground") : (light ? "text-white/70 hover:text-white" : "text-muted-foreground hover:text-foreground"))}>
            {on && <motion.span layoutId={`lang-${id}`} className={cn("absolute inset-0 rounded-lg", light ? "bg-sun" : "bg-brand")} transition={{ type: "spring", bounce: 0.2, duration: 0.4 }} />}
            <span className="relative">{l === "en" ? "EN" : "हिंदी"}</span>
          </button>
        );
      })}
    </div>
  );
}

function useAuthSafe() {
  try { return useAuth(); } catch { return null; }
}
