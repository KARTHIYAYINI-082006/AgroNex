import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { ChevronRight, Clock3, MapPin, Phone, Tractor } from "lucide-react";
import { api } from "@/lib/api";
import i18n from "@/lib/i18n";
import { fmtNum, fmtTime } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { QueryState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import type { OpJob } from "./opTypes";

export default function OpJobs() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ["opJobs"], queryFn: () => api<OpJob[]>("/op/jobs"), refetchInterval: 60_000 });
  const hi = i18n.language === "hi";
  return (
    <div>
      <div className="mb-4 flex items-end justify-between">
        <h1 className="font-display text-[28px] font-semibold tracking-tight">{t("op.today_jobs")}</h1>
        {q.data && q.data.length > 0 && <span className="rounded-full bg-primary-soft px-2.5 py-1 font-mono text-sm font-bold text-primary">{q.data.length}</span>}
      </div>
      <QueryState q={q} empty={(d) => d.length === 0} emptyHint={t("op.no_jobs")}>
        {(jobs) => (
          <ol className="relative flex flex-col gap-3">
            {jobs.map((j, i) => {
              const st = j.job?.status ?? j.status;
              return (
                <motion.li key={j.booking_id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06, duration: 0.35 }}>
                  <Link to="/op/job/$bid" params={{ bid: String(j.booking_id) }} className="group block">
                    <Card className="overflow-hidden p-0 transition-[transform,box-shadow] duration-200 group-active:scale-[0.99] group-hover:shadow-lift">
                      <div className="flex items-stretch">
                        <div className="flex w-[88px] shrink-0 flex-col items-center justify-center gap-0.5 bg-forest px-2 py-4 text-white">
                          <Clock3 className="size-4 text-sun" />
                          <p className="text-center font-mono text-[17px] leading-tight font-bold tabular-nums">{fmtTime(j.scheduled_start)}</p>
                        </div>
                        <div className="min-w-0 flex-1 p-4">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[17px] leading-tight font-semibold">{hi ? j.service_hi : j.service_en}</p>
                            <StatusBadge status={st} className="text-xs" />
                          </div>
                          <div className="mt-2.5 space-y-1.5 text-[14.5px]">
                            <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 shrink-0 text-primary" /><span>{hi ? j.village_hi : j.village_en} · {j.field_name} · <b>{fmtNum(j.field_acres)}</b> {t("units.acres")}</span></p>
                            <p className="flex items-center gap-2"><Phone className="size-4 shrink-0 text-primary" />{j.farmer_name} {j.farmer_phone && <span className="text-muted-foreground">{j.farmer_phone}</span>}</p>
                            <p className="flex items-center gap-2"><Tractor className="size-4 shrink-0 text-primary" /><span className="font-mono font-semibold">{j.machine_code}{j.implement_code ? ` + ${j.implement_code}` : ""}</span></p>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between border-t border-border bg-primary-soft/40 px-4 py-2.5 text-[15px] font-semibold text-primary">
                        {t("op.open_job")}
                        <ChevronRight className="size-5 transition-transform group-hover:translate-x-1" />
                      </div>
                    </Card>
                  </Link>
                </motion.li>
              );
            })}
          </ol>
        )}
      </QueryState>
    </div>
  );
}
