import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, type Page } from "@/lib/api";
import type { Village } from "@/lib/types";
import { byId, useVillages } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtINR } from "@/lib/format";
import { nameOf } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/StatusBadge";
import { PageHeader, Pager, QueryState, SearchInput, Table, Tabs, Td } from "@/components/ui/misc";
import { InvoiceDialog, type Invoice, type Payment } from "./Billing";

type DueRow = {
  farmer_id: number; name: string; phone: string | null; village_id: number; balance: string; invoices: number; oldest: string; days: number;
  buckets: Record<"0_30" | "31_60" | "60_plus", string>; last_reminder_on: string | null; promise: { date: string; note: string | null } | null;
};
type Dues = { items: DueRow[]; total: string; aging: Record<"0_30" | "31_60" | "60_plus", string>; by_village: { village_id: number; name_en: string; name_hi: string; amount: string }[] };

export default function DuesPage() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("dues");
  return (
    <div>
      <PageHeader title={t("nav.dues")} subtitle={t("dues.subtitle")} />
      <Tabs value={tab} onValueChange={setTab} tabs={[{ value: "dues", label: t("dues.tab_dues") }, { value: "payments", label: t("dues.tab_payments") }]} />
      {tab === "dues" ? <DuesView /> : <Payments />}
    </div>
  );
}

function DuesView() {
  const { t } = useTranslation();
  const [village, setVillage] = React.useState("");
  const [q, setQ] = React.useState("");
  const [farmer, setFarmer] = React.useState<DueRow | null>(null);
  const villages = useVillages();
  const dues = useQuery({ queryKey: ["dues", village, q], queryFn: () => api<Dues>("/dues", { query: { village_id: village, q } }) });
  return (
    <QueryState q={dues}>
      {(d) => (
        <div className="grid gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <StatCard label={t("dues.total")} value={fmtINR(d.total)} hint={t("dues.farmers_n", { n: d.items.length })} tone="danger" />
            <StatCard label={t("dues.age_0_30")} value={fmtINR(d.aging["0_30"])} tone="success" />
            <StatCard label={t("dues.age_31_60")} value={fmtINR(d.aging["31_60"])} tone="warning" />
            <StatCard label={t("dues.age_60_plus")} value={fmtINR(d.aging["60_plus"])} tone="danger" />
          </div>
          {d.by_village.length > 0 && (
            <Card className="p-4">
              <p className="mb-2 text-sm font-semibold">{t("dues.by_village")}</p>
              <div className="h-56">
                <ResponsiveContainer>
                  <BarChart data={d.by_village.map((v) => ({ name: nameOf(v), amount: Number(v.amount) }))} margin={{ left: 8, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="var(--color-border)" />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} angle={-20} height={50} textAnchor="end" />
                    <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => fmtINR(v)} width={80} />
                    <Tooltip formatter={(v) => fmtINR(Number(v))} />
                    <Bar dataKey="amount" name={t("common.amount")} fill="var(--color-soil)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          )}
          <div className="flex flex-wrap gap-3">
            <Select value={village} onChange={(e) => setVillage(e.target.value)} className="w-full sm:w-56">
              <option value="">{t("dues.all_villages")}</option>
              {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
            </Select>
            <SearchInput value={q} onChange={setQ} className="w-full sm:w-64" placeholder={t("billing.search")} />
          </div>
          <DuesTable rows={d.items} villages={byId(villages.data)} onOpen={setFarmer} />
          {farmer && <FarmerInvoices row={farmer} onClose={() => setFarmer(null)} />}
        </div>
      )}
    </QueryState>
  );
}

function DuesTable({ rows, villages, onOpen }: { rows: DueRow[]; villages: Record<number, Village>; onOpen: (r: DueRow) => void }) {
  const { t } = useTranslation();
  if (!rows.length) return <Card className="p-6 text-center text-sm text-muted-foreground">{t("dues.none")}</Card>;
  return (
    <Table head={[t("requests.farmer"), t("common.village"), t("dues.balance"), t("dues.age_0_30"), t("dues.age_31_60"), t("dues.age_60_plus"), t("dues.oldest"), t("dues.last_reminder"), t("dues.promise")]}>
      {rows.map((r) => (
        <tr key={r.farmer_id} className={cn("cursor-pointer hover:bg-muted/50", r.days > 60 && "bg-destructive-soft/40")} onClick={() => onOpen(r)}>
          <Td className="font-medium">{r.name}<p className="text-xs text-muted-foreground">{r.phone} · {t("dues.bills_n", { n: r.invoices })}</p></Td>
          <Td>{nameOf(villages[r.village_id])}</Td>
          <Td className="font-semibold tabular-nums text-destructive">{fmtINR(r.balance)}</Td>
          {(["0_30", "31_60", "60_plus"] as const).map((b) => <Td key={b} className="tabular-nums">{Number(r.buckets[b]) ? fmtINR(r.buckets[b]) : "—"}</Td>)}
          <Td>{fmtDate(r.oldest)}<p className="text-xs text-muted-foreground">{t("dues.days_n", { n: r.days })}</p></Td>
          <Td>{r.last_reminder_on ? fmtDate(r.last_reminder_on) : "—"}</Td>
          <Td>{r.promise ? <Badge tone="accent" title={r.promise.note ?? ""}>{fmtDate(r.promise.date)}</Badge> : "—"}</Td>
        </tr>
      ))}
    </Table>
  );
}

function FarmerInvoices({ row, onClose }: { row: DueRow; onClose: () => void }) {
  const { t } = useTranslation();
  const [openId, setOpenId] = React.useState<number | null>(null);
  const list = useQuery({ queryKey: ["invoices", "farmer", row.farmer_id], queryFn: () => api<Page<Invoice>>("/invoices", { query: { farmer_id: row.farmer_id, page_size: 100 } }) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={row.name} description={`${row.phone ?? ""} · ${t("dues.balance")} ${fmtINR(row.balance)}`} className="max-w-2xl">
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <Table head={[t("billing.number"), t("common.date"), t("common.total"), t("billing.balance"), t("common.status")]}>
            {d.items.map((x) => (
              <tr key={x.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOpenId(x.id)}>
                <Td className="font-mono text-xs font-semibold">{x.number}</Td>
                <Td>{fmtDate(x.issue_date)}</Td>
                <Td className="tabular-nums">{fmtINR(x.total)}</Td>
                <Td className="tabular-nums">{Number(x.balance) ? fmtINR(x.balance) : "—"}</Td>
                <Td><StatusBadge status={x.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
      {openId && <InvoiceDialog id={openId} onClose={() => setOpenId(null)} />}
    </Dialog>
  );
}

function Payments() {
  const { t } = useTranslation();
  const [method, setMethod] = React.useState("");
  const [page, setPage] = React.useState(1);
  const list = useQuery({ queryKey: ["payments", method, page], queryFn: () => api<Page<Payment & { farmer_name: string; invoice_number: string }>>("/payments", { query: { method, page } }) });
  return (
    <>
      <Tabs value={method} onValueChange={(v) => { setMethod(v); setPage(1); }} tabs={[{ value: "", label: t("common.all") }, { value: "cash", label: t("billing.method_cash") }, { value: "upi", label: t("billing.method_upi") }]} />
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("common.date"), t("billing.number"), t("requests.farmer"), t("billing.method"), t("billing.reference"), t("common.amount")]}>
              {d.items.map((p) => (
                <tr key={p.id}>
                  <Td>{fmtDateTime(p.paid_at)}</Td>
                  <Td className="font-mono text-xs">{p.invoice_number}</Td>
                  <Td>{p.farmer_name}</Td>
                  <Td><Badge tone={p.method === "upi" ? "info" : "success"}>{t(`billing.method_${p.method}`)}</Badge></Td>
                  <Td className="text-xs">{p.reference ?? "—"}</Td>
                  <Td className="font-semibold tabular-nums">{fmtINR(p.amount)}</Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}
