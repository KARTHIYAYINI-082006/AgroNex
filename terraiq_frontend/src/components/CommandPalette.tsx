import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export type PaletteItem = { to: string; label: string; section: string; icon: React.ReactNode };

/** ⌘K / Ctrl+K page switcher. */
export function CommandPalette({ items, open, onOpenChange }: { items: PaletteItem[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [q, setQ] = React.useState("");
  const [idx, setIdx] = React.useState(0);
  const listRef = React.useRef<HTMLUListElement>(null);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);
  React.useEffect(() => { if (open) { setQ(""); setIdx(0); } }, [open]);
  React.useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${idx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  const needle = q.trim().toLowerCase();
  const hits = items.filter((i) => !needle || `${i.label} ${i.section}`.toLowerCase().includes(needle));
  const go = (i: PaletteItem | undefined) => {
    if (!i) return;
    onOpenChange(false);
    void nav({ to: i.to });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx((n) => Math.min(n + 1, hits.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setIdx((n) => Math.max(n - 1, 0)); }
    if (e.key === "Enter") { e.preventDefault(); go(hits[idx]); }
  };

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-forest/40 backdrop-blur-[3px] data-[state=open]:animate-fade-in" />
        <D.Content onKeyDown={onKeyDown}
          className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-3xl border border-border bg-card shadow-lift focus:outline-none data-[state=open]:animate-pop-in">
          <D.Title className="sr-only">{t("nav.search_pages")}</D.Title>
          <D.Description className="sr-only">{t("nav.search_pages")}</D.Description>
          <div className="flex items-center gap-3 border-b border-border px-4">
            <Search className="size-[18px] text-primary" />
            <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setIdx(0); }} placeholder={t("nav.search_pages")}
              className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted-foreground" />
            <kbd className="rounded-md border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">Esc</kbd>
          </div>
          <ul ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
            {hits.length === 0 && <li className="px-3 py-10 text-center text-[13px] text-muted-foreground">{t("nav.no_results")}</li>}
            {hits.map((i, n) => (
              <li key={i.to} data-idx={n}>
                <button type="button" onMouseMove={() => setIdx(n)} onClick={() => go(i)}
                  className={cn("flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left text-[13.5px] transition-colors cursor-pointer [&_svg]:size-4",
                    n === idx ? "bg-primary-soft text-foreground" : "text-foreground/75")}>
                  <span className={cn("grid size-8 place-items-center rounded-lg border transition-colors", n === idx ? "border-primary/30 bg-card text-primary" : "border-border text-muted-foreground")}>{i.icon}</span>
                  <span className="flex-1 font-medium">{i.label}</span>
                  <span className="text-[11px] text-muted-foreground">{i.section}</span>
                  {n === idx && <CornerDownLeft className="!size-3.5 text-primary" />}
                </button>
              </li>
            ))}
          </ul>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
