import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { changeLanguage, useAuth } from "@/lib/auth";
import { setLang, type Lang } from "@/lib/i18n";

/** "EN | हिंदी" switch shown on every screen. `local` = don't sync to server (public pages). */
export function LanguageSwitch({ local = false, className, onChange }: { local?: boolean; className?: string; onChange?: (l: Lang) => void }) {
  const { i18n, t } = useTranslation();
  const auth = useAuthSafe();
  const pick = (l: Lang) => {
    if (local) setLang(l);
    else void changeLanguage(l, !!auth?.user);
    onChange?.(l);
  };
  return (
    <div role="group" aria-label={t("common.language")} className={cn("inline-flex items-center rounded-full border border-border bg-card p-0.5 text-xs font-medium", className)}>
      {(["en", "hi"] as const).map((l) => (
        <button key={l} type="button" onClick={() => pick(l)}
          className={cn("rounded-full px-2.5 py-1 cursor-pointer", i18n.language === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
          {l === "en" ? "EN" : "हिंदी"}
        </button>
      ))}
    </div>
  );
}

function useAuthSafe() {
  try { return useAuth(); } catch { return null; }
}
