import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "@/lib/api";
import i18n from "@/lib/i18n";
import { byId, useSettings, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtTime, todayIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { PageHeader, QueryState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";

type Block = { booking_id: number; blocked_from: string; start: string; end: string; travel_minutes: number; status: string; farmer: string; village_id: number; service_en: string; service_hi: string; acres: string };
type Row = { kind: "machine" | "operator"; id: number; label: string; name: string; type: string; status: string; blocks: Block[]; away: { from: string; to: string; reason: string }[] };

const shift = (d: string, n: number) => new Date(new Date(`${d}T12:00:00+05:30`).getTime() + n * 86400000).toISOString().slice(0, 10);

/** Timeline grid: rows = machines and operators, columns = hours of the work day (IST). Travel is shown hatched. */
export default function Board() {
  const { t } = useTranslation();
  const [day, setDay] = React.useState(todayIST());
  const [filter, setFilter] = React.useState<"all" | "machine" | "operator">("all");
  const settings = useSettings();
  const vmap = byId(useVillages().data);
  const q = useQuery({ queryKey: ["board", day], queryFn: () => api<{ rows: Row[] }>("/board", { query: { on: day } }), refetchInterval: 60_000 });

  const startH = Number(String(settings.data?.work_day_start ?? "06:00").slice(0, 2));
  const endH = Math.max(startH + 6, Number(String(settings.data?.work_day_end ?? "19:00").slice(0, 2)) + 1);
  const dayStart = new Date(`${day}T${String(startH).padStart(2, "0")}:00:00+05:30`).getTime();
  const span = (endH - startH) * 3600000;
  const pct = (iso: string) => Math.min(100, Math.max(0, ((new Date(iso).getTime() - dayStart) / span) * 100));
  const hours = Array.from({ length: endH - startH }, (_, i) => startH + i);
  const nowPct = pct(new Date().toISOString());

  return (
    <div>
      <PageHeader title={t("nav.board")} subtitle={t("board.subtitle")} actions={<>
        <Button variant="outline" size="icon" onClick={() => setDay(shift(day, -1))} aria-label={t("common.prev")}><ChevronLeft /></Button>
        <Input type="date" className="w-40" value={day} onChange={(e) => setDay(e.target.value)} />
        <Button variant="outline" size="icon" onClick={() => setDay(shift(day, 1))} aria-label={t("common.next")}><ChevronRight /></Button>
        <Button variant="outline" onClick={() => setDay(todayIST())}>{t("common.today")}</Button>
      </>} />
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
        {(["all", "machine", "operator"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={cn("rounded-full border px-3.5 py-1.5 font-medium transition-colors cursor-pointer", filter === f ? "border-primary/40 bg-primary-soft text-primary" : "border-border bg-card hover:border-primary/25")}>{t(`board.filter_${f}`)}</button>
        ))}
        <span className="ml-auto flex items-center gap-3 text-muted-foreground">
          <span className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded bg-primary/80" /> {t("board.job")}</span>
          <span className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded bg-[repeating-linear-gradient(45deg,#d9770655_0_4px,transparent_4px_8px)] border border-warning/40" /> {t("board.travel")}</span>
          <span className="flex items-center gap-1"><span className="inline-block h-3 w-5 rounded bg-destructive-soft border border-destructive/30" /> {t("board.away")}</span>
        </span>
      </div>
      <QueryState q={q} empty={(d) => d.rows.length === 0}>
        {(d) => (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <div className="min-w-[900px]">
              <div className="sticky top-0 z-10 flex border-b border-border bg-muted/60 text-xs text-muted-foreground">
                <div className="w-44 shrink-0 px-3 py-2 font-medium">{t("board.resource")}</div>
                <div className="relative flex flex-1">
                  {hours.map((h) => <div key={h} className="flex-1 border-l border-border px-1 py-2">{String(h).padStart(2, "0")}:00</div>)}
                </div>
              </div>
              {d.rows.filter((r) => filter === "all" || r.kind === filter).map((r) => (
                <div key={`${r.kind}-${r.id}`} className="flex border-b border-border last:border-0">
                  <div className="w-44 shrink-0 px-3 py-2">
                    <p className="truncate text-sm font-medium">{r.label}</p>
                    <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                      {r.kind === "machine" ? t(`machine_type.${r.type}`) : t("roles.operator")}
                      {r.status !== "available" && <StatusBadge status={r.status} />}
                    </p>
                  </div>
                  <div className={cn("relative h-14 flex-1", r.status === "breakdown" && "bg-destructive-soft/40")}>
                    {hours.map((h, i) => <div key={h} className="absolute top-0 h-full border-l border-border/60" style={{ left: `${(i / hours.length) * 100}%` }} />)}
                    {nowPct > 0 && nowPct < 100 && day === todayIST() && <div className="absolute top-0 z-20 h-full w-0.5 bg-destructive" style={{ left: `${nowPct}%` }} />}
                    {r.away.map((a, i) => (
                      <div key={i} title={a.reason} className="absolute top-1 bottom-1 rounded bg-destructive-soft border border-destructive/30 px-1 text-[10px] text-destructive overflow-hidden"
                        style={{ left: `${pct(a.from)}%`, width: `${Math.max(1, pct(a.to) - pct(a.from))}%` }}>{t("board.away")}: {a.reason}</div>
                    ))}
                    {r.blocks.map((b) => {
                      const l = pct(b.blocked_from), s = pct(b.start), e = pct(b.end);
                      if (e <= 0 || l >= 100) return null;
                      return (
                        <div key={b.booking_id} className="absolute top-1.5 bottom-1.5 flex overflow-hidden rounded-lg text-[11px] shadow-[0_2px_6px_-2px_rgb(22_32_26/0.35)] transition-transform hover:z-10 hover:scale-y-105" style={{ left: `${l}%`, width: `${Math.max(1.5, e - l)}%` }}
                          title={`${b.farmer} · ${i18n.language === "hi" ? b.service_hi : b.service_en} · ${fmtTime(b.start)}–${fmtTime(b.end)} · ${t("board.travel")} ${b.travel_minutes} ${t("units.minutes")}`}>
                          <div className="h-full bg-[repeating-linear-gradient(45deg,#d9770655_0_4px,transparent_4px_8px)] border-y border-l border-warning/40" style={{ width: `${((s - l) / Math.max(0.01, e - l)) * 100}%` }} />
                          <div className={cn("flex-1 truncate px-1.5 py-1 leading-tight text-white", b.status === "delayed" ? "bg-warning" : b.status === "completed" ? "bg-success/80" : b.status === "in_progress" ? "bg-info" : "bg-primary/85")}>
                            <span className="font-medium">{b.farmer}</span> · {nameOf(vmap[b.village_id])}
                            <br />{fmtTime(b.start)}–{fmtTime(b.end)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </QueryState>
    </div>
  );
}
