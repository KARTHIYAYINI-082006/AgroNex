import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Landmark, PhoneCall, Printer, Sprout, Tractor } from "lucide-react";
import { api } from "@/lib/api";
import { fmtDate, fmtINR, fmtNum } from "@/lib/format";
import { nameOf } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { PageHeader, QueryState, Table, Tabs, Td } from "@/components/ui/misc";

/* Two-series palette validated for colour-blind separation on white (dataviz validator). */
const C_WORK = "#2b6cb0";
const C_COLLECTED = "#c07a2c";

type MachineUse = { machine_id: number; code: string; name: string; type: string; status: string; jobs: number; booked_hours: string; meter_hours: string; available_hours: string; utilization_pct: number; income: string; diesel: string };
type Dash = {
  period: string; from: string; to: string; season: string | null;
  income: { total: string; work: string; tools: string };
  cost: { total: string; diesel: string; repairs: string; wages: string; emis: string };
  profit: string; collected: string; collections_by_method: Record<string, string>;
  series: { date: string; income: number; collected: number }[];
  machines: MachineUse[]; idle_machines: MachineUse[];
  dues: { total: string; aging: Record<string, string>; by_village: { village_id: number; name_en: string; name_hi: string; amount: string }[]; top: { farmer_id: number; name: string; phone: string | null; balance: string; days: number }[] };
  requests: { new: number; callback_pending: number; waiting_ok: number };
  emis_due: { count: number; amount: string; overdue: number };
  subsidy: { pending: string; received: string };
};

const axisTick = { fontSize: 11, fill: "var(--color-muted-foreground)" };
const short = (v: number) => (v >= 100000 ? `₹${fmtNum(v / 100000, 1)}L` : v >= 1000 ? `₹${fmtNum(v / 1000, 1)}k` : `₹${v}`);

export default function Dashboard() {
  const { t } = useTranslation();
  const [period, setPeriod] = React.useState("today");
  const q = useQuery({ queryKey: ["dashboard", period], queryFn: () => api<Dash>("/dashboard", { query: { period } }), refetchInterval: 60_000 });
  return (
    <div className="grid gap-4">
      <PageHeader title={t("nav.dashboard")} subtitle={q.data ? `${fmtDate(q.data.from)} – ${fmtDate(q.data.to)}${q.data.season ? ` · ${q.data.season}` : ""}` : undefined}
        actions={<Button variant="outline" className="no-print" onClick={() => window.print()}><Printer /> {t("common.print")}</Button>} />
      <div className="no-print">
        <Tabs value={period} onValueChange={setPeriod} tabs={["today", "week", "season"].map((p) => ({ value: p, label: t(`dash.p_${p}`) }))} />
      </div>
      <QueryState q={q}>{(d) => <DashBody d={d} />}</QueryState>
    </div>
  );
}

function DashBody({ d }: { d: Dash }) {
  const { t } = useTranslation();
  const profit = Number(d.profit);
  const [showTable, setShowTable] = React.useState(false);
  const util = [...d.machines].sort((a, b) => b.utilization_pct - a.utilization_pct);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label={t("dash.income")} value={fmtINR(d.income.total)} hint={`${t("dash.work")} ${fmtINR(d.income.work)} · ${t("dash.tools")} ${fmtINR(d.income.tools)}`} tone="primary" />
        <StatCard label={t("dash.running_cost")} value={fmtINR(d.cost.total)} hint={t("dash.cost_hint")} tone="soil" />
        <StatCard label={t("dash.profit")} value={<span className={cn(profit < 0 && "text-destructive")}>{fmtINR(d.profit)}</span>} tone={profit < 0 ? "danger" : "success"} />
        <StatCard label={t("dash.collected")} value={fmtINR(d.collected)} hint={`${t("billing.method_cash")} ${fmtINR(d.collections_by_method.cash ?? 0)} · UPI ${fmtINR(d.collections_by_method.upi ?? 0)}`} tone="info" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link to="/app/requests"><StatCard label={t("dash.open_requests")} value={d.requests.new} hint={t("dash.callbacks_n", { n: d.requests.callback_pending })} icon={<PhoneCall />} tone="accent" /></Link>
        <Link to="/app/billing"><StatCard label={t("billing.waiting_ok")} value={d.requests.waiting_ok} icon={<Sprout />} tone="warning" /></Link>
        <Link to="/app/finance"><StatCard label={t("dash.emis_month")} value={fmtINR(d.emis_due.amount)} hint={d.emis_due.overdue ? t("dash.overdue_n", { n: d.emis_due.overdue }) : t("finance.emis_n", { n: d.emis_due.count })} icon={<Landmark />} tone={d.emis_due.overdue ? "danger" : "soil"} /></Link>
        <Link to="/app/finance"><StatCard label={t("finance.subsidy_pending")} value={fmtINR(d.subsidy.pending)} hint={`${t("finance.subsidy_received")} ${fmtINR(d.subsidy.received)}`} tone="success" /></Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="p-4 lg:col-span-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">{t("dash.money_by_day")}</p>
            <button className="no-print text-xs text-primary underline" onClick={() => setShowTable((v) => !v)}>{showTable ? t("dash.show_chart") : t("dash.show_table")}</button>
          </div>
          {showTable ? (
            <div className="max-h-64 overflow-y-auto">
              <Table head={[t("common.date"), t("dash.work_value"), t("dash.collected")]}>
                {d.series.map((s) => <tr key={s.date}><Td>{fmtDate(s.date)}</Td><Td>{fmtINR(s.income)}</Td><Td>{fmtINR(s.collected)}</Td></tr>)}
              </Table>
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer>
                {d.series.length > 1 ? (
                  <LineChart data={d.series} margin={{ left: 0, right: 12, top: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis dataKey="date" tick={axisTick} tickFormatter={(v) => fmtDate(v).replace(/\s\d{4}$/, "")} minTickGap={24} />
                    <YAxis tick={axisTick} tickFormatter={short} width={56} />
                    <Tooltip formatter={(v) => fmtINR(Number(v))} labelFormatter={(l) => fmtDate(String(l))} />
                    <Legend iconType="plainline" />
                    <Line type="monotone" dataKey="income" name={t("dash.work_value")} stroke={C_WORK} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    <Line type="monotone" dataKey="collected" name={t("dash.collected")} stroke={C_COLLECTED} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  </LineChart>
                ) : (
                  <BarChart data={[{ name: t("dash.work_value"), v: d.series[0]?.income ?? 0, fill: C_WORK }, { name: t("dash.collected"), v: d.series[0]?.collected ?? 0, fill: C_COLLECTED }]} margin={{ left: 0, right: 12, top: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis dataKey="name" tick={axisTick} />
                    <YAxis tick={axisTick} tickFormatter={short} width={56} />
                    <Tooltip formatter={(v) => fmtINR(Number(v))} cursor={{ fill: "var(--color-muted)" }} />
                    <Bar dataKey="v" name={t("common.amount")} radius={[4, 4, 0, 0]} maxBarSize={56} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}
        </Card>
        <Card className="p-4 lg:col-span-2">
          <p className="mb-2 text-sm font-semibold">{t("dash.cost_split")}</p>
          <dl className="grid grid-cols-2 gap-y-2 text-sm">
            {(["diesel", "wages", "repairs", "emis"] as const).map((k) => (
              <React.Fragment key={k}>
                <dt className="text-muted-foreground">{t(`dash.cost_${k}`)}</dt>
                <dd className="text-right font-medium tabular-nums">{fmtINR(d.cost[k])}</dd>
              </React.Fragment>
            ))}
            <dt className="border-t pt-2 font-semibold">{t("common.total")}</dt>
            <dd className="border-t pt-2 text-right font-semibold tabular-nums">{fmtINR(d.cost.total)}</dd>
          </dl>
          <p className="mt-4 mb-2 text-sm font-semibold">{t("dash.dues_age")}</p>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            {(["0_30", "31_60", "60_plus"] as const).map((k) => (
              <React.Fragment key={k}><dt className="text-muted-foreground">{t(`dues.age_${k}`)}</dt><dd className="text-right tabular-nums">{fmtINR(d.dues.aging[k])}</dd></React.Fragment>
            ))}
            <dt className="font-semibold">{t("dues.total")}</dt><dd className="text-right font-semibold tabular-nums text-destructive">{fmtINR(d.dues.total)}</dd>
          </dl>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <p className="mb-1 text-sm font-semibold">{t("dash.utilization")}</p>
          <p className="mb-2 text-xs text-muted-foreground">{t("dash.utilization_hint")}</p>
          <div style={{ height: Math.max(160, util.length * 30) }}>
            <ResponsiveContainer>
              <BarChart data={util.map((m) => ({ name: m.code, pct: m.utilization_pct, label: m.name, hours: m.booked_hours }))} layout="vertical" margin={{ left: 8, right: 32 }}>
                <CartesianGrid horizontal={false} stroke="var(--color-border)" />
                <XAxis type="number" domain={[0, 100]} tick={axisTick} tickFormatter={(v) => `${v}%`} />
                <YAxis type="category" dataKey="name" tick={axisTick} width={72} />
                <Tooltip formatter={(v, _n, p) => [`${v}% · ${fmtNum(p.payload.hours, 1)} h`, p.payload.label]} cursor={{ fill: "var(--color-muted)" }} />
                <Bar dataKey="pct" fill="var(--color-primary)" radius={[0, 4, 4, 0]} maxBarSize={18} label={{ position: "right", fontSize: 11, fill: "var(--color-foreground)", formatter: (v: unknown) => `${v}%` }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <p className="mb-2 flex items-center gap-2 text-sm font-semibold"><Tractor className="size-4" /> {t("dash.idle")}</p>
          {d.idle_machines.length === 0 ? <p className="text-sm text-muted-foreground">{t("dash.no_idle")}</p> : (
            <div className="flex flex-wrap gap-2">
              {d.idle_machines.map((m) => <Badge key={m.machine_id} tone="warning">{m.code} · {m.name}</Badge>)}
            </div>
          )}
          <p className="mt-4 mb-2 text-sm font-semibold">{t("dash.top_dues")}</p>
          {d.dues.top.length === 0 ? <p className="text-sm text-muted-foreground">{t("dues.none")}</p> : (
            <Table head={[t("requests.farmer"), t("dues.days_short"), t("dues.balance")]}>
              {d.dues.top.map((x) => (
                <tr key={x.farmer_id}>
                  <Td>{x.name}<p className="text-xs text-muted-foreground">{x.phone}</p></Td>
                  <Td>{x.days > 60 ? <Badge tone="danger"><AlertTriangle className="size-3" /> {x.days}</Badge> : x.days}</Td>
                  <Td className="text-right font-semibold tabular-nums">{fmtINR(x.balance)}</Td>
                </tr>
              ))}
            </Table>
          )}
          <p className="mt-4 mb-2 text-sm font-semibold">{t("dues.by_village")}</p>
          <div className="grid gap-1 text-sm">
            {d.dues.by_village.slice(0, 6).map((v) => {
              const max = Number(d.dues.by_village[0]?.amount || 1);
              return (
                <div key={v.village_id} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-2">
                  <span className="truncate">{nameOf(v)}</span>
                  <span className="h-2 rounded-full bg-muted"><span className="block h-2 rounded-full bg-soil" style={{ width: `${(Number(v.amount) / max) * 100}%` }} /></span>
                  <span className="text-right tabular-nums">{fmtINR(v.amount)}</span>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      <Card className="p-4">
        <p className="mb-2 text-sm font-semibold">{t("dash.per_machine")}</p>
        <Table head={[t("finance.machine"), t("finance.jobs"), t("dash.booked_h"), t("dash.meter_h"), t("dash.util"), t("dash.work_value"), t("dash.cost_diesel")]}>
          {d.machines.map((m) => (
            <tr key={m.machine_id}>
              <Td className="font-medium">{m.code}<p className="text-xs text-muted-foreground">{m.name}</p></Td>
              <Td>{m.jobs}</Td><Td>{fmtNum(m.booked_hours, 1)}</Td><Td>{fmtNum(m.meter_hours, 1)}</Td>
              <Td>{m.utilization_pct}%</Td><Td>{fmtINR(m.income)}</Td><Td>{fmtINR(m.diesel)}</Td>
            </tr>
          ))}
        </Table>
      </Card>
    </>
  );
}
