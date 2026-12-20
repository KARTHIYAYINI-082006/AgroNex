import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-border bg-card shadow-soft", className)} {...p} />;
}
export function CardHeader({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-wrap items-start justify-between gap-3 p-4 pb-2 sm:p-5 sm:pb-2", className)} {...p} />;
}
export function CardTitle({ className, ...p }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h3 className={cn("text-[15px] font-semibold leading-tight", className)} {...p} />;
}
export function CardContent({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-4 pt-2 sm:p-5 sm:pt-2", className)} {...p} />;
}

const tones = {
  default: "bg-muted text-muted-foreground",
  primary: "bg-primary-soft text-primary",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  danger: "bg-destructive-soft text-destructive",
  info: "bg-info-soft text-info",
  soil: "bg-soil-soft text-soil",
  accent: "bg-accent-soft text-accent",
} as const;
const dots = {
  default: "bg-muted-foreground/60", primary: "bg-primary", success: "bg-success", warning: "bg-warning",
  danger: "bg-destructive", info: "bg-info", soil: "bg-soil", accent: "bg-accent",
} as const;
export type Tone = keyof typeof tones;
export const toneClass = (t: Tone) => tones[t];

export function Badge({ tone = "default", dot, className, children, ...p }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone; dot?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-current/15 ring-inset [&_svg]:size-3", tones[tone], className)} {...p}>
      {dot && <span aria-hidden className={cn("size-1.5 rounded-full", dots[tone])} />}
      {children}
    </span>
  );
}

/** KPI tile. Clickable tiles lift on hover; the coloured rule on the left carries the tone. */
export function StatCard({ label, value, hint, icon, tone = "primary", onClick }: {
  label: React.ReactNode; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode; tone?: Tone; onClick?: () => void;
}) {
  return (
    <Card onClick={onClick}
      className={cn("group relative h-full min-w-0 overflow-hidden p-4 transition-[transform,box-shadow,border-color] duration-300 ease-out hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-lift sm:p-5", onClick && "cursor-pointer")}>
      <span aria-hidden className={cn("absolute inset-y-4 left-0 w-[3px] rounded-r-full opacity-70 transition-opacity group-hover:opacity-100", dots[tone])} />
      <div className="flex items-center justify-between gap-2">
        <p className="line-clamp-1 text-xs font-medium break-all text-muted-foreground">{label}</p>
        {icon && <span className={cn("grid size-8 shrink-0 place-items-center rounded-xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 [&_svg]:size-4", tones[tone])}>{icon}</span>}
      </div>
      <p className="mt-2.5 font-mono text-xl font-semibold tracking-tight tabular-nums sm:text-[26px] sm:leading-8">{value}</p>
      {hint && <p className="mt-1.5 line-clamp-1 text-[11.5px] break-all text-muted-foreground">{hint}</p>}
    </Card>
  );
}
