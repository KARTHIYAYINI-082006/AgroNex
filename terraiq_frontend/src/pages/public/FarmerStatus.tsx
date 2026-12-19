import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useParams } from "@tanstack/react-router";
import { CalendarCheck2, Download, Hourglass, Phone, ReceiptIndianRupee, Sprout, Tractor } from "lucide-react";
import { api, API_URL } from "@/lib/api";
import { setLang, hasSavedLang } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtINR, fmtNum, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { QueryState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { LanguageSwitch } from "@/components/LanguageSwitch";

type Svc = { code: string; name_en: string; name_hi: string; unit: string } | null;
type Status = {
  business: { name: string | null; phone: string | null };
  farmer: { name: string; village_en: string; village_hi: string; language: "en" | "hi" };
  requests: { id: number; service: Svc; preferred_date: string | null; status: string; queue_position: number | null; queue_total: number; received_at: string }[];
  bookings: { id: number; service: Svc; start: string; end: string; status: string; delay_reason: string | null; machine: string; field: string | null }[];
  jobs: { id: number; service: Svc; date: string; qty: string; amount: string; status: string; stuck_minutes: number }[];
  invoices: { id: number; number: string; date: string; total: string; paid: string; balance: string; status: string }[];
  total_due: string;
};

export default function FarmerStatus() {
  const { t, i18n } = useTranslation();
  const { token } = useParams({ strict: false }) as { token: string };
  const q = useQuery({ queryKey: ["public", token], queryFn: () => api<Status>(`/public/status/${token}`), refetchInterval: 60_000, retry: 1 });
  React.useEffect(() => {
    if (q.data && !hasSavedLang()) setLang(q.data.farmer.language, false);
  }, [q.data]);
  const sv = (s: Svc) => (s ? (i18n.language === "hi" ? s.name_hi : s.name_en) : "—");
  return (
    <div className="min-h-screen bg-background">
      <header className="sticky top-0 z-10 flex items-center gap-2 border-b bg-primary px-4 py-3 text-primary-foreground">
        <Sprout className="size-5" />
        <p className="flex-1 font-semibold">{q.data?.business.name ?? "TerraIQ"}</p>
        <div className="rounded-lg bg-card text-foreground"><LanguageSwitch /></div>
      </header>
      <main className="mx-auto grid max-w-lg gap-4 p-4">
        <QueryState q={q}>
          {(d) => (
            <>
              <div>
                <p className="text-sm text-muted-foreground">{t("pub.namaste")}</p>
                <h1 className="text-2xl font-bold">{d.farmer.name}</h1>
                <p className="text-sm text-muted-foreground">{i18n.language === "hi" ? d.farmer.village_hi : d.farmer.village_en}</p>
              </div>

              <Card className={cn("p-4", Number(d.total_due) > 0 ? "bg-destructive-soft/60" : "bg-success-soft")}>
                <p className="text-sm text-muted-foreground">{t("pub.total_due")}</p>
                <p className="text-3xl font-bold tabular-nums">{fmtINR(d.total_due)}</p>
                {Number(d.total_due) === 0 && <p className="text-sm text-success">{t("pub.all_paid")}</p>}
              </Card>

              <Section icon={<CalendarCheck2 />} title={t("pub.bookings")} empty={d.bookings.length === 0} emptyText={t("pub.no_bookings")}>
                {d.bookings.map((b) => (
                  <Card key={b.id} className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold">{sv(b.service)}</p><StatusBadge status={b.status} />
                    </div>
                    <p className="text-lg font-bold">{fmtDate(b.start)} · {fmtTime(b.start)}–{fmtTime(b.end)}</p>
                    <p className="flex items-center gap-1 text-sm text-muted-foreground"><Tractor className="size-4" /> {b.machine}{b.field && ` · ${b.field}`}</p>
                    {b.delay_reason && <p className="mt-1 text-sm text-warning">{t("pub.delay")}: {b.delay_reason}</p>}
                  </Card>
                ))}
              </Section>

              {d.requests.length > 0 && (
                <Section icon={<Hourglass />} title={t("pub.waiting")}>
                  {d.requests.map((r) => (
                    <Card key={r.id} className="p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{sv(r.service)}</p><StatusBadge status={r.status} />
                      </div>
                      {r.queue_position ? <p className="text-lg font-bold">{t("pub.queue_pos", { n: r.queue_position, total: r.queue_total })}</p>
                        : <p className="text-sm text-muted-foreground">{t("pub.will_call")}</p>}
                      <p className="text-xs text-muted-foreground">{t("pub.asked_on", { d: fmtDateTime(r.received_at) })}{r.preferred_date && ` · ${t("pub.wanted_on", { d: fmtDate(r.preferred_date) })}`}</p>
                    </Card>
                  ))}
                </Section>
              )}

              <Section icon={<ReceiptIndianRupee />} title={t("pub.bills")} empty={d.invoices.length === 0} emptyText={t("pub.no_bills")}>
                {d.invoices.map((i) => (
                  <Card key={i.id} className="flex items-center justify-between gap-2 p-3">
                    <div>
                      <p className="font-mono text-xs">{i.number} · {fmtDate(i.date)}</p>
                      <p className="font-semibold">{fmtINR(i.total)} {Number(i.balance) > 0 && <span className="text-sm text-destructive">({t("pub.balance")} {fmtINR(i.balance)})</span>}</p>
                      <StatusBadge status={i.status} />
                    </div>
                    <a className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm hover:bg-muted" href={`${API_URL}/api/v1/public/status/${token}/invoices/${i.id}/pdf`}><Download className="size-4" /> PDF</a>
                  </Card>
                ))}
              </Section>

              {d.jobs.length > 0 && (
                <Section icon={<Tractor />} title={t("pub.work_done")}>
                  {d.jobs.map((j) => (
                    <Card key={j.id} className="flex items-center justify-between p-3 text-sm">
                      <div><p className="font-medium">{sv(j.service)}</p><p className="text-xs text-muted-foreground">{fmtDate(j.date)} · {fmtNum(j.qty)} {j.service && t(`units.${j.service.unit}`)}</p></div>
                      <div className="text-right"><p className="font-semibold">{fmtINR(j.amount)}</p><StatusBadge status={j.status} /></div>
                    </Card>
                  ))}
                </Section>
              )}

              {d.business.phone && (
                <a href={`tel:${d.business.phone}`} className="flex items-center justify-center gap-2 rounded-xl bg-primary p-4 text-lg font-semibold text-primary-foreground">
                  <Phone /> {t("pub.call")} {d.business.phone}
                </a>
              )}
            </>
          )}
        </QueryState>
      </main>
    </div>
  );
}

function Section({ icon, title, children, empty, emptyText }: { icon: React.ReactNode; title: string; children: React.ReactNode; empty?: boolean; emptyText?: string }) {
  return (
    <section className="grid gap-2">
      <h2 className="flex items-center gap-2 font-semibold [&_svg]:size-5 [&_svg]:text-primary">{icon} {title}</h2>
      {empty ? <p className="text-sm text-muted-foreground">{emptyText}</p> : children}
    </section>
  );
}
