import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Download, Printer } from "lucide-react";
import { api, download } from "@/lib/api";
import { fmtDate, todayIST } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form";
import { PageHeader, QueryState, Table, Tabs, Td } from "@/components/ui/misc";

const KINDS = ["jobs", "invoices", "payments", "dues", "machines", "diesel", "maintenance"] as const;
type Rep = { kind: string; from: string; to: string; columns: string[]; rows: (string | number)[][] };

export default function Reports() {
  const { t } = useTranslation();
  const [kind, setKind] = React.useState<string>("jobs");
  const [from, setFrom] = React.useState(todayIST(-29));
  const [to, setTo] = React.useState(todayIST());
  const [busy, setBusy] = React.useState(false);
  const q = useQuery({ queryKey: ["report", kind, from, to], enabled: !!from && !!to && from <= to,
    queryFn: () => api<Rep>(`/reports/${kind}`, { query: { date_from: from, date_to: to } }) });
  const csv = async () => {
    setBusy(true);
    try { await download(`/reports/${kind}`, `terraiq-${kind}-${from}-${to}.csv`, { date_from: from, date_to: to, format: "csv" }); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4">
      <PageHeader title={t("nav.reports")} subtitle={t("reports.subtitle")} actions={
        <div className="no-print flex gap-2">
          <Button variant="outline" onClick={() => window.print()}><Printer /> {t("common.print")}</Button>
          <Button loading={busy} onClick={() => void csv()}><Download /> {t("common.export_csv")}</Button>
        </div>
      } />
      <div className="no-print grid gap-3">
        <Tabs value={kind} onValueChange={setKind} tabs={KINDS.map((k) => ({ value: k, label: t(`reports.k_${k}`) }))} />
        {kind !== "dues" && (
          <div className="flex flex-wrap gap-3">
            <Field label={t("common.from")}><Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label={t("common.to")}><Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
        )}
      </div>
      <QueryState q={q} empty={(d) => d.rows.length === 0}>
        {(d) => (
          <Card className="p-3">
            <p className="mb-2 text-sm font-semibold">{t(`reports.k_${kind}`)} · {kind === "dues" ? t("reports.as_of", { d: fmtDate(todayIST()) }) : `${fmtDate(d.from)} – ${fmtDate(d.to)}`} · {t("reports.rows_n", { n: d.rows.length })}</p>
            <Table head={d.columns}>
              {d.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <Td key={j} className="whitespace-nowrap text-xs">{String(c)}</Td>)}</tr>)}
            </Table>
          </Card>
        )}
      </QueryState>
    </div>
  );
}
