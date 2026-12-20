import * as React from "react";
import * as T from "@radix-ui/react-tabs";
import { motion } from "framer-motion";
import { AlertTriangle, ChevronLeft, ChevronRight, Loader2, RefreshCw, Search, Sprout, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { errorText } from "@/lib/api";
import { Button } from "./button";
import { Input } from "./form";

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("size-4 animate-spin text-primary", className)} />;
}

/** Full-area loader: a seedling that sways while it waits. */
export function Loading({ label }: { label?: string }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex flex-col items-center justify-center gap-3 py-20 text-[13px] text-muted-foreground">
      <span className="relative grid size-12 place-items-center rounded-2xl bg-primary-soft text-primary">
        <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/10 [animation-duration:1.8s]" />
        <Sprout className="size-6 origin-bottom animate-sway [animation-duration:1.6s]" />
      </span>
      {label ?? t("common.loading")}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton rounded-lg", className)} />;
}

/** Placeholder shaped like a list/table while a query loads. */
export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-label={t("common.loading")} className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex gap-4 border-b border-border bg-muted/50 px-4 py-3">
        {[20, 28, 16, 12].map((w) => <div key={w} style={{ width: `${w}%` }}><Skeleton className="h-2.5" /></div>)}
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-border px-4 py-3.5 last:border-0" style={{ opacity: 1 - i * 0.12 }}>
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/5" /><Skeleton className="h-2.5 w-1/4" /></div>
          <Skeleton className="hidden h-3 w-24 sm:block" />
          <Skeleton className="h-5 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function StateBox({ icon, tone, children }: { icon: React.ReactNode; tone: string; children: React.ReactNode }) {
  return (
    <div className="flex animate-fade-up flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border bg-card/50 px-6 py-14 text-center">
      <div className={cn("mb-2 grid size-12 place-items-center rounded-2xl [&_svg]:size-6", tone)}>{icon}</div>
      {children}
    </div>
  );
}

export function Empty({ title, hint, icon }: { title?: string; hint?: string; icon?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <StateBox icon={icon ?? <Sprout />} tone="bg-primary-soft text-primary">
      <p className="font-display text-lg font-semibold">{title ?? t("common.empty")}</p>
      {hint && <p className="max-w-sm text-[13px] text-muted-foreground">{hint}</p>}
    </StateBox>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <StateBox icon={<AlertTriangle />} tone="bg-destructive-soft text-destructive">
      <p className="max-w-md text-[13px] font-medium text-destructive">{errorText(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          <RefreshCw /> {t("common.retry")}
        </Button>
      )}
    </StateBox>
  );
}

/** Renders loading / error / empty states for a query, otherwise children. */
export function QueryState<T>({ q, empty, children, emptyHint, skeleton }: {
  q: { isLoading: boolean; error: unknown; data: T | undefined; refetch: () => unknown };
  empty?: (d: T) => boolean; emptyHint?: string; children: (d: T) => React.ReactNode; skeleton?: React.ReactNode;
}) {
  if (q.isLoading) return <>{skeleton ?? <SkeletonRows />}</>;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (q.data === undefined) return null;
  if (empty?.(q.data)) return <Empty hint={emptyHint} />;
  return <>{children(q.data)}</>;
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-display text-[26px] leading-tight font-semibold tracking-tight sm:text-[32px]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[13.5px] text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 no-print max-sm:w-full max-sm:[&>button]:flex-1">{actions}</div>}
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder, className }: {
  value: string; onChange: (v: string) => void; placeholder?: string; className?: string;
}) {
  const { t } = useTranslation();
  return (
    <div className={cn("group relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-primary" />
      <Input className="px-9" type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder ?? t("common.search")} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label={t("common.close")}
          className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** Segmented tabs with a sliding card that follows the active tab. */
export function Tabs({ value, onValueChange, tabs, children, tone = "default" }: {
  value: string; onValueChange: (v: string) => void; tabs: { value: string; label: React.ReactNode }[]; children?: React.ReactNode;
  /** "light" = for use on the dark forest/dawn panels. */
  tone?: "default" | "light";
}) {
  const light = tone === "light";
  const id = React.useId();
  return (
    <T.Root value={value} onValueChange={onValueChange} className="min-w-0 max-w-full">
      <T.List className={cn("inline-flex max-w-full gap-0.5 overflow-x-auto rounded-xl border p-1 [scrollbar-width:none]", light ? "border-white/15 bg-white/10 backdrop-blur" : "mb-4 border-border bg-muted/70")}>
        {tabs.map((tb) => (
          <T.Trigger key={tb.value} value={tb.value}
            className={cn("relative shrink-0 rounded-lg px-3.5 py-1.5 text-[13px] font-medium whitespace-nowrap transition-colors data-[state=active]:text-foreground cursor-pointer",
              light ? "text-white/75 hover:text-white" : "text-muted-foreground hover:text-foreground")}>
            {tb.value === value && (
              <motion.span layoutId={`tab-${id}`} className="absolute inset-0 rounded-lg border border-border/80 bg-card shadow-[0_1px_3px_rgb(22_32_26/0.1)]" transition={{ type: "spring", bounce: 0.15, duration: 0.45 }} />
            )}
            <span className="relative">{tb.label}</span>
          </T.Trigger>
        ))}
      </T.List>
      {children}
    </T.Root>
  );
}

export function Table({ head, children, className }: { head: React.ReactNode[]; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("overflow-x-auto rounded-2xl border border-border bg-card shadow-soft", className)}>
      <table className="w-full text-[13px]">
        <thead className="border-b border-border bg-muted/55 text-left text-[10.5px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
          <tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-3.5 py-2.5 font-semibold first:pl-4 last:pr-4">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-border/80 [&>tr]:transition-colors [&>tr]:duration-150 [&>tr:hover]:bg-primary-soft/40">{children}</tbody>
      </table>
    </div>
  );
}

export function Td({ className, ...p }: React.TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn("px-3.5 py-2.5 align-middle first:pl-4 last:pr-4", className)} {...p} />;
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex items-center justify-end gap-1.5 text-xs no-print">
      <Button size="icon" variant="outline" className="size-9 rounded-full" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t("common.prev")}><ChevronLeft /></Button>
      <span className="rounded-full bg-muted px-3 py-1.5 font-mono text-muted-foreground">{t("common.page_of", { page, pages })}</span>
      <Button size="icon" variant="outline" className="size-9 rounded-full" disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t("common.next")}><ChevronRight /></Button>
    </div>
  );
}
