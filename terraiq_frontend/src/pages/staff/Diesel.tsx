import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { AlertTriangle } from "lucide-react";
import { api, type Page } from "@/lib/api";
import { byId, useMachines, useSettings } from "@/lib/queries";
import { fmtDateTime, fmtINR, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Badge, StatCard } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, Table, Tabs, Td } from "@/components/ui/misc";

type Row = { machine_id: number; fills: number; litres: string; amount: string; engine_hours: string; avg_litres_per_hour: string | null; flagged_fills: number };
type Fill = {
  id: number; machine_id: number; booking_id: number | null; litres: string; amount: string; meter_reading: string; photo_url: string | null;
  entered_by: number | null; filled_at: string; flagged: boolean; litres_per_hour: string | null;
};

export default function Diesel() {
  const { t } = useTranslation();
  const machines = byId(useMachines().data);
  const factor = Number(useSettings().data?.diesel_flag_factor ?? 1.3);
  const [machine, setMachine] = React.useState("");
  const [tab, setTab] = React.useState("all");
  const [page, setPage] = React.useState(1);
  const report = useQuery({ queryKey: ["diesel-report"], queryFn: () => api<{ items: Row[] }>("/diesel/report") });
  const fills = useQuery({
    queryKey: ["diesel", machine, tab, page],
    queryFn: () => api<Page<Fill>>("/diesel", { query: { machine_id: machine, flagged: tab === "flagged" ? "true" : undefined, page } }),
  });
  const totals = report.data?.items.reduce((s, r) => ({ l: s.l + Number(r.litres), a: s.a + Number(r.amount), f: s.f + r.flagged_fills }), { l: 0, a: 0, f: 0 });

  return (
    <div className="grid gap-4">
      <PageHeader title={t("nav.diesel")} subtitle={t("diesel.subtitle", { x: factor })} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label={t("diesel.total_litres")} value={`${fmtNum(totals?.l ?? 0, 1)} ${t("units.litre")}`} tone="info" />
        <StatCard label={t("diesel.total_spend")} value={fmtINR(totals?.a ?? 0)} tone="soil" />
        <StatCard label={t("diesel.flagged")} value={totals?.f ?? 0} tone="danger" onClick={() => setTab("flagged")} />
      </div>
      <QueryState q={report} empty={(d) => d.items.length === 0}>
        {(d) => (
          <Table head={[t("finance.machine"), t("diesel.fills"), t("diesel.litres"), t("common.amount"), t("diesel.hours"), t("diesel.avg_lph"), t("diesel.flagged")]}>
            {d.items.map((r) => (
              <tr key={r.machine_id} className="cursor-pointer hover:bg-muted/50" onClick={() => { setMachine(String(r.machine_id)); setPage(1); }}>
                <Td className="font-medium">{machines[r.machine_id]?.name ?? r.machine_id}<p className="text-xs text-muted-foreground">{machines[r.machine_id]?.code}</p></Td>
                <Td>{r.fills}</Td>
                <Td>{fmtNum(r.litres, 1)}</Td>
                <Td>{fmtINR(r.amount)}</Td>
                <Td>{fmtNum(r.engine_hours, 1)}</Td>
                <Td>{r.avg_litres_per_hour ? `${fmtNum(r.avg_litres_per_hour)} L/h` : "—"}</Td>
                <Td>{r.flagged_fills ? <Badge tone="danger"><AlertTriangle className="size-3" /> {r.flagged_fills}</Badge> : "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
      <div className="flex flex-wrap items-start gap-3">
        <Tabs value={tab} onValueChange={(v) => { setTab(v); setPage(1); }} tabs={[{ value: "all", label: t("diesel.all_fills") }, { value: "flagged", label: t("diesel.flagged") }]} />
        <Select value={machine} onChange={(e) => { setMachine(e.target.value); setPage(1); }} className="w-full sm:w-56">
          <option value="">{t("diesel.all_machines")}</option>
          {Object.values(machines).map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}
        </Select>
      </div>
      <QueryState q={fills} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("common.date"), t("finance.machine"), t("diesel.litres"), t("common.amount"), t("diesel.meter"), t("diesel.lph"), t("common.photo")]}>
              {d.items.map((f) => (
                <tr key={f.id} className={cn(f.flagged && "bg-destructive-soft/50")}>
                  <Td>{fmtDateTime(f.filled_at)}</Td>
                  <Td>{machines[f.machine_id]?.code}</Td>
                  <Td>{fmtNum(f.litres, 1)}</Td>
                  <Td>{fmtINR(f.amount)}</Td>
                  <Td>{fmtNum(f.meter_reading, 1)}</Td>
                  <Td>{f.litres_per_hour ? <span className={cn(f.flagged && "font-semibold text-destructive")}>{fmtNum(f.litres_per_hour)} {f.flagged && <Badge tone="danger">{t("diesel.too_high")}</Badge>}</span> : "—"}</Td>
                  <Td>{f.photo_url ? <a href={f.photo_url} target="_blank" rel="noreferrer" className="text-primary underline">{t("common.view")}</a> : "—"}</Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
    </div>
  );
}
