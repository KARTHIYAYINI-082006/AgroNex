import * as React from "react";
import { cn } from "@/lib/utils";

/** TerraIQ mark: ploughed furrows rolling toward the horizon under a rising harvest sun, on a forest tile. */
export function LogoMark({ className }: { className?: string }) {
  const id = React.useId();
  return (
    <svg viewBox="0 0 48 48" className={cn("size-8 shrink-0", className)} role="img" aria-label="TerraIQ">
      <defs>
        <linearGradient id={`${id}g`} x1="6" y1="2" x2="42" y2="46" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1f6b46" />
          <stop offset="1" stopColor="#0f3322" />
        </linearGradient>
        <radialGradient id={`${id}s`} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(31 19) scale(9)">
          <stop stopColor="#ffd77a" />
          <stop offset="1" stopColor="#efb43f" />
        </radialGradient>
        <clipPath id={`${id}c`}><rect width="48" height="48" rx="13" /></clipPath>
      </defs>
      <g clipPath={`url(#${id}c)`}>
        <rect width="48" height="48" fill={`url(#${id}g)`} />
        <circle cx="31" cy="19" r="7" fill={`url(#${id}s)`} />
        <path d="M-2 29c10-4 22-4 52 0v21H-2Z" fill="#2f8a55" />
        <path d="M-2 33c12-3 26-3 52 1M-2 38.5c14-2.5 30-2.5 52 1.5M-2 44c16-2 34-2 52 2" stroke="#0f3322" strokeOpacity=".55" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
      <rect x=".75" y=".75" width="46.5" height="46.5" rx="12.25" fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="1.5" />
    </svg>
  );
}

/** Mark + wordmark. `tone="light"` for use on dark (forest) panels. */
export function Logo({ className, sub, tone = "dark" }: { className?: string; sub?: React.ReactNode; tone?: "dark" | "light" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="leading-none">
        <span className={cn("block font-display text-[19px] font-semibold tracking-tight", tone === "light" ? "text-white" : "text-foreground")}>
          Terra<span className={tone === "light" ? "text-sun" : "text-primary"}>IQ</span>
        </span>
        {sub && <span className={cn("mt-1 block text-[10.5px] font-medium", tone === "light" ? "text-white/60" : "text-muted-foreground")}>{sub}</span>}
      </span>
    </span>
  );
}
