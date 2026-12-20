import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useParams } from "@tanstack/react-router";
import { CalendarCheck2, CheckCircle2, Download, Hourglass, MapPin, Phone, ReceiptIndianRupee, Tractor } from "lucide-react";
import { api, API_URL } from "@/lib/api";
import { setLang, hasSavedLang } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtINR, fmtNum, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { QueryState, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { LogoMark } from "@/components/Logo";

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
    <div className="min-h-screen">
      <header className="glass sticky top-0 z-10 border-b border-border/80">
        <div className="mx-auto flex h-16 max-w-lg items-center gap-3 px-4">
          <LogoMark className="size-9" />
          <p className="flex-1 truncate font-display text-[17px] font-semibold">{q.data?.business.name ?? "TerraIQ"}</p>
          <LanguageSwitch />
        </div>
      </header>
      <main className="mx-auto grid max-w-lg gap-6 px-4 pt-5 pb-32">
        <QueryState q={q} skeleton={<div className="grid gap-3"><Skeleton className="h-44 rounded-3xl" /><Skeleton className="h-24 rounded-2xl" /><Skeleton className="h-24 rounded-2xl" /></div>}>
          {(d) => {
            const due = Number(d.total_due) > 0;
            return (
              <>
                <section className="relative animate-fade-up overflow-hidden rounded-3xl bg-dawn p-5 text-white shadow-lift">
                  <div aria-hidden className="absolute inset-0 bg-furrows-light" />
                  <div aria-hidden className="absolute -top-8 right-6 size-24 rounded-full bg-sun/60 blur-2xl" />
                  <div className="relative">
                    <p className="text-sm font-medium text-sun">{t("pub.namaste")} 🙏</p>
                    <h1 className="mt-0.5 font-display text-3xl font-semibold tracking-tight">{d.farmer.name}</h1>
                    <p className="mt-0.5 flex items-center gap-1 text-sm text-white/70"><MapPin className="size-3.5" />{i18n.language === "hi" ? d.farmer.village_hi : d.farmer.village_en}</p>
                    <div className={cn("mt-5 flex items-center justify-between gap-3 rounded-2xl p-4 ring-1", due ? "bg-white text-foreground ring-white" : "bg-white/10 ring-white/15")}>
                      <div>
                        <p className={cn("text-[13px] font-medium", due ? "text-muted-foreground" : "text-white/70")}>{t("pub.total_due")}</p>
                        <p className={cn("font-mono text-3xl font-bold tracking-tight tabular-nums", due && "text-destructive")}>{fmtINR(d.total_due)}</p>
                      </div>
                      {!due && <span className="flex items-center gap-1.5 rounded-full bg-success px-3 py-1.5 text-[13px] font-semibold text-white"><CheckCircle2 className="size-4" />{t("pub.all_paid")}</span>}
                      {due && <ReceiptIndianRupee className="size-9 text-destructive/30" />}
                    </div>
                  </div>
                </section>

                <Section icon={<CalendarCheck2 />} title={t("pub.bookings")} empty={d.bookings.length === 0} emptyText={t("pub.no_bookings")}>
                  {d.bookings.map((b) => (
                    <Card key={b.id} className="overflow-hidden p-0">
                      <div className="flex items-start justify-between gap-2 p-4 pb-3">
                        <p className="font-semibold">{sv(b.service)}</p><StatusBadge status={b.status} />
                      </div>
                      <div className="flex items-center gap-3 border-t border-border bg-primary-soft/40 px-4 py-3">
                        <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-card text-center leading-none shadow-soft">
                          <span className="font-display text-lg font-bold text-primary">{new Date(b.start).toLocaleDateString(i18n.language === "hi" ? "hi-IN" : "en-IN", { day: "numeric", timeZone: "Asia/Kolkata" })}</span>
                        </span>
                        <div className="min-w-0">
                          <p className="text-lg font-bold leading-tight">{fmtDate(b.start)}</p>
                          <p className="text-[15px] font-medium text-foreground/80">{fmtTime(b.start)} – {fmtTime(b.end)}</p>
                        </div>
                      </div>
                      <p className="flex items-center gap-1.5 px-4 py-2.5 text-sm text-muted-foreground"><Tractor className="size-4 text-primary" /> {b.machine}{b.field && ` · ${b.field}`}</p>
                      {b.delay_reason && <p className="mx-4 mb-3 rounded-xl bg-warning-soft px-3 py-2 text-sm text-warning">{t("pub.delay")}: {b.delay_reason}</p>}
                    </Card>
                  ))}
                </Section>

                {d.requests.length > 0 && (
                  <Section icon={<Hourglass />} title={t("pub.waiting")}>
                    {d.requests.map((r) => (
                      <Card key={r.id} className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-semibold">{sv(r.service)}</p><StatusBadge status={r.status} />
                        </div>
                        {r.queue_position ? (
                          <div className="mt-3">
                            <p className="text-lg font-bold">{t("pub.queue_pos", { n: r.queue_position, total: r.queue_total })}</p>
                            <div className="mt-2 flex gap-1" aria-hidden>
                              {Array.from({ length: Math.min(r.queue_total, 12) }, (_, i) => (
                                <span key={i} className={cn("h-2 flex-1 rounded-full", i + 1 < r.queue_position! ? "bg-primary/30" : i + 1 === r.queue_position ? "bg-sun" : "bg-muted")} />
                              ))}
                            </div>
                          </div>
                        ) : <p className="mt-2 text-sm text-muted-foreground">{t("pub.will_call")}</p>}
                        <p className="mt-2 text-xs text-muted-foreground">{t("pub.asked_on", { d: fmtDateTime(r.received_at) })}{r.preferred_date && ` · ${t("pub.wanted_on", { d: fmtDate(r.preferred_date) })}`}</p>
                      </Card>
                    ))}
                  </Section>
                )}

                <Section icon={<ReceiptIndianRupee />} title={t("pub.bills")} empty={d.invoices.length === 0} emptyText={t("pub.no_bills")}>
                  {d.invoices.map((i) => (
                    <Card key={i.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <p className="font-mono text-xs text-muted-foreground">{i.number} · {fmtDate(i.date)}</p>
                        <p className="mt-0.5 text-lg font-bold">{fmtINR(i.total)}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <StatusBadge status={i.status} />
                          {Number(i.balance) > 0 && <span className="text-sm font-medium text-destructive">{t("pub.balance")} {fmtINR(i.balance)}</span>}
                        </div>
                      </div>
                      <a className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-input bg-card px-3.5 text-sm font-semibold text-primary transition hover:border-primary/40 hover:bg-primary-soft" href={`${API_URL}/api/v1/public/status/${token}/invoices/${i.id}/pdf`}><Download className="size-4" /> PDF</a>
                    </Card>
                  ))}
                </Section>

                {d.jobs.length > 0 && (
                  <Section icon={<Tractor />} title={t("pub.work_done")}>
                    <Card className="divide-y divide-border p-0">
                      {d.jobs.map((j) => (
                        <div key={j.id} className="flex items-center justify-between gap-3 p-4 text-sm">
                          <div className="min-w-0"><p className="font-semibold">{sv(j.service)}</p><p className="text-xs text-muted-foreground">{fmtDate(j.date)} · {fmtNum(j.qty)} {j.service && t(`units.${j.service.unit}`)}</p></div>
                          <div className="flex flex-col items-end gap-1"><p className="font-bold">{fmtINR(j.amount)}</p><StatusBadge status={j.status} /></div>
                        </div>
                      ))}
                    </Card>
                  </Section>
                )}

                {d.business.phone && (
                  <div className="fixed inset-x-0 bottom-0 z-10 px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
                    <a href={`tel:${d.business.phone}`} className="mx-auto flex h-14 max-w-lg items-center justify-center gap-2 rounded-2xl bg-brand text-lg font-semibold text-primary-foreground shadow-glow transition active:scale-[0.98]">
                      <Phone className="size-5" /> {t("pub.call")} {d.business.phone}
                    </a>
                  </div>
                )}
              </>
            );
          }}
        </QueryState>
      </main>
    </div>
  );
}

function Section({ icon, title, children, empty, emptyText }: { icon: React.ReactNode; title: string; children: React.ReactNode; empty?: boolean; emptyText?: string }) {
  return (
    <section className="grid gap-2.5">
      <h2 className="flex items-center gap-2 font-display text-xl font-semibold [&_svg]:size-5 [&_svg]:text-primary">{icon} {title}</h2>
      {empty ? <p className="rounded-2xl border border-dashed border-border px-4 py-5 text-center text-sm text-muted-foreground">{emptyText}</p> : children}
    </section>
  );
}
