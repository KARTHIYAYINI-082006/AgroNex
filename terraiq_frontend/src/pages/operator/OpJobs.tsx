import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { ChevronRight, MapPin, Phone, Tractor } from "lucide-react";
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
      <h1 className="mb-3 text-xl font-semibold">{t("op.today_jobs")}</h1>
      <QueryState q={q} empty={(d) => d.length === 0} emptyHint={t("op.no_jobs")}>
        {(jobs) => (
          <div className="flex flex-col gap-3">
            {jobs.map((j) => (
              <Link key={j.booking_id} to="/op/job/$bid" params={{ bid: String(j.booking_id) }}>
                <Card className="p-4 active:bg-muted">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-2xl font-semibold tabular-nums">{fmtTime(j.scheduled_start)}</p>
                      <p className="text-base font-medium">{hi ? j.service_hi : j.service_en}</p>
                    </div>
                    <StatusBadge status={j.job?.status ?? j.status} className="text-sm" />
                  </div>
                  <div className="mt-3 space-y-1.5 text-[15px]">
                    <p className="flex items-center gap-2"><MapPin className="size-4 text-muted-foreground" />{hi ? j.village_hi : j.village_en} · {j.field_name} · {fmtNum(j.field_acres)} {t("units.acres")}</p>
                    <p className="flex items-center gap-2"><Phone className="size-4 text-muted-foreground" />{j.farmer_name} {j.farmer_phone && <span className="text-muted-foreground">{j.farmer_phone}</span>}</p>
                    <p className="flex items-center gap-2"><Tractor className="size-4 text-muted-foreground" />{j.machine_code}{j.implement_code ? ` + ${j.implement_code}` : ""}</p>
                  </div>
                  <div className="mt-3 flex items-center justify-end text-sm font-medium text-primary">{t("op.open_job")} <ChevronRight className="size-4" /></div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}
