import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { Calculator, CheckCircle2, FileUp, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { byId, useAct, useMachines } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtINR, fmtNum, todayIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, QueryState, Table, Tabs, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";

type PayItem = { id: number; operator_id: number; operator_name: string | null; jobs: number; hours: string; rate: string; amount: string };
type PayRun = { id: number; period_from: string; period_to: string; status: string; total: string; paid_at: string | null; created_at: string; items: PayItem[] };
type Preview = { operator_id: number; operator_name: string; jobs: number; hours: string; rate: string; amount: string };
type Emi = { id: number; loan_id: number; installment_no: number; due_date: string; amount: string; status: string; paid_at: string | null };
type Loan = {
  id: number; machine_id: number | null; lender: string; principal: string; annual_rate_pct: string; tenure_months: number; emi_amount: string;
  start_date: string; notes: string | null; paid_count: number; outstanding: string; next_due: string | null; emis: Emi[];
};
type DueEmi = Emi & { lender: string; machine_id: number | null; overdue: boolean };
type Claim = {
  id: number; machine_id: number; scheme: string; machine_cost: string; subsidy_pct: string; claim_amount: string; status: string; applied_on: string;
  status_dates: Record<string, string>; document_urls: { url: string; name: string }[]; amount_received: string; notes: string | null;
};

export default function Finance() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("payroll");
  return (
    <div>
      <PageHeader title={t("nav.finance")} subtitle={t("finance.subtitle")} />
      <Tabs value={tab} onValueChange={setTab} tabs={["payroll", "loans", "subsidy"].map((x) => ({ value: x, label: t(`finance.tab_${x}`) }))} />
      {tab === "payroll" && <Payroll />}
      {tab === "loans" && <Loans />}
      {tab === "subsidy" && <Subsidy />}
    </div>
  );
}

/* ---------------- payroll ---------------- */
function Payroll() {
  const { t } = useTranslation();
  const [range, setRange] = React.useState({ from: todayIST(-6), to: todayIST() });
  const runs = useQuery({ queryKey: ["payroll"], queryFn: () => api<PayRun[]>("/payroll") });
  const preview = useQuery({
    queryKey: ["payroll-preview", range], enabled: !!range.from && !!range.to && range.to >= range.from,
    queryFn: () => api<Preview[]>("/payroll/preview", { query: { period_from: range.from, period_to: range.to } }),
  });
  const create = useAct(() => api("/payroll", { body: { period_from: range.from, period_to: range.to } }), { invalidate: [["payroll"]], success: t("finance.payroll_made") });
  const paid = useAct((id: number) => api(`/payroll/${id}/paid`, { method: "POST" }), { invalidate: [["payroll"]], success: t("finance.marked_paid") });
  const del = useAct((id: number) => api(`/payroll/${id}`, { method: "DELETE" }), { invalidate: [["payroll"]], success: t("finance.deleted") });
  const previewTotal = preview.data?.reduce((s, x) => s + Number(x.amount), 0) ?? 0;
  return (
    <div className="grid gap-4">
      <Card className="p-4">
        <p className="mb-3 text-sm text-muted-foreground">{t("finance.payroll_hint")}</p>
        <div className="flex flex-wrap items-end gap-3">
          <Field label={t("common.from")}><Input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></Field>
          <Field label={t("common.to")}><Input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></Field>
          <Button disabled={!preview.data?.length} loading={create.isPending} onClick={() => create.mutate(undefined)}><Calculator /> {t("finance.make_payroll")}</Button>
        </div>
        <div className="mt-3">
          <QueryState q={preview} empty={(d) => d.length === 0} emptyHint={t("finance.no_hours")}>
            {(d) => (
              <Table head={[t("finance.operator"), t("finance.jobs"), t("finance.hours"), t("finance.rate"), t("common.amount")]}>
                {d.map((x) => (
                  <tr key={x.operator_id}><Td>{x.operator_name}</Td><Td>{x.jobs}</Td><Td>{fmtNum(x.hours, 1)}</Td><Td>{fmtINR(x.rate)}/{t("units.hour")}</Td><Td className="font-semibold">{fmtINR(x.amount)}</Td></tr>
                ))}
                <tr><Td colSpan={4} className="text-right font-semibold">{t("common.total")}</Td><Td className="font-bold">{fmtINR(previewTotal)}</Td></tr>
              </Table>
            )}
          </QueryState>
        </div>
      </Card>
      <QueryState q={runs} empty={(d) => d.length === 0}>
        {(d) => (
          <div className="grid gap-3">
            {d.map((r) => (
              <Card key={r.id} className="p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{fmtDate(r.period_from)} – {fmtDate(r.period_to)}</p>
                    <p className="text-xs text-muted-foreground">{r.paid_at ? `${t("finance.paid_on")} ${fmtDateTime(r.paid_at)}` : `${t("finance.made_on")} ${fmtDateTime(r.created_at)}`}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-lg font-bold">{fmtINR(r.total)}</span>
                    <StatusBadge status={r.status} />
                    {r.status === "draft" && <>
                      <Button size="sm" loading={paid.isPending && paid.variables === r.id} onClick={() => paid.mutate(r.id)}><CheckCircle2 /> {t("finance.mark_paid")}</Button>
                      <Button size="sm" variant="ghost" aria-label={t("common.delete")} onClick={() => del.mutate(r.id)}><Trash2 /></Button>
                    </>}
                  </div>
                </div>
                <div className="grid gap-1 text-sm sm:grid-cols-2">
                  {r.items.map((i) => <p key={i.id}>{i.operator_name} · {t("finance.hours_jobs", { h: fmtNum(i.hours, 1), n: i.jobs })} · <b>{fmtINR(i.amount)}</b></p>)}
                </div>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
    </div>
  );
}

/* ---------------- loans ---------------- */
function Loans() {
  const { t } = useTranslation();
  const machines = byId(useMachines().data);
  const [adding, setAdding] = React.useState(false);
  const [openId, setOpenId] = React.useState<number | null>(null);
  const loans = useQuery({ queryKey: ["loans"], queryFn: () => api<Loan[]>("/loans") });
  const due = useQuery({ queryKey: ["emis-due"], queryFn: () => api<DueEmi[]>("/emis/due", { query: { days: 31 } }) });
  const pay = useAct((id: number) => api(`/emis/${id}/pay`, { method: "POST" }), { invalidate: [["loans"], ["emis-due"], ["loan"]], success: t("finance.emi_paid") });
  const outstanding = loans.data?.reduce((s, l) => s + Number(l.outstanding), 0) ?? 0;
  const dueSum = due.data?.reduce((s, e) => s + Number(e.amount), 0) ?? 0;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label={t("finance.outstanding")} value={fmtINR(outstanding)} tone="soil" />
        <StatCard label={t("finance.emis_due_30")} value={fmtINR(dueSum)} hint={t("finance.emis_n", { n: due.data?.length ?? 0 })} tone="warning" />
        <Card className="flex items-center justify-center p-4"><Button onClick={() => setAdding(true)}><Plus /> {t("finance.add_loan")}</Button></Card>
      </div>
      {!!due.data?.length && (
        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold">{t("finance.upcoming_emis")}</p>
          <div className="grid gap-2">
            {due.data.map((e) => (
              <div key={e.id} className={cn("flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 text-sm", e.overdue && "border-destructive/40 bg-destructive-soft/40")}>
                <span>{e.lender}{e.machine_id && ` · ${machines[e.machine_id]?.name ?? ""}`} · #{e.installment_no} · {fmtDate(e.due_date)} {e.overdue && <Badge tone="danger">{t("status.overdue")}</Badge>}</span>
                <span className="flex items-center gap-2"><b>{fmtINR(e.amount)}</b><Button size="sm" loading={pay.isPending && pay.variables === e.id} onClick={() => pay.mutate(e.id)}>{t("finance.pay_emi")}</Button></span>
              </div>
            ))}
          </div>
        </Card>
      )}
      <QueryState q={loans} empty={(d) => d.length === 0}>
        {(d) => (
          <Table head={[t("finance.lender"), t("finance.machine"), t("finance.principal"), t("finance.rate_pct"), t("finance.emi"), t("finance.paid_of"), t("finance.outstanding"), t("finance.next_due")]}>
            {d.map((l) => (
              <tr key={l.id} className="cursor-pointer hover:bg-muted/50" onClick={() => setOpenId(l.id)}>
                <Td className="font-medium">{l.lender}</Td>
                <Td>{l.machine_id ? machines[l.machine_id]?.name : "—"}</Td>
                <Td>{fmtINR(l.principal)}</Td>
                <Td>{fmtNum(l.annual_rate_pct)}%</Td>
                <Td>{fmtINR(l.emi_amount)}</Td>
                <Td>{l.paid_count}/{l.tenure_months}</Td>
                <Td className="font-semibold">{fmtINR(l.outstanding)}</Td>
                <Td>{l.next_due ? fmtDate(l.next_due) : "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
      {adding && <LoanForm onClose={() => setAdding(false)} />}
      {openId && <LoanDetail id={openId} onClose={() => setOpenId(null)} onPay={(id) => pay.mutate(id)} paying={pay.isPending} />}
    </div>
  );
}

function LoanForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const machines = useMachines();
  type V = { machine_id: string; lender: string; principal: string; annual_rate_pct: string; tenure_months: string; start_date: string; notes: string };
  const form = useForm<V>({ defaultValues: { start_date: todayIST(), annual_rate_pct: "9", tenure_months: "60" } });
  const [p, r, n] = [Number(form.watch("principal") || 0), Number(form.watch("annual_rate_pct") || 0) / 1200, Number(form.watch("tenure_months") || 0)];
  const emi = n > 0 ? (r === 0 ? p / n : (p * r * (1 + r) ** n) / ((1 + r) ** n - 1)) : 0;
  const save = useAct((v: V) => api("/loans", { body: { ...v, machine_id: v.machine_id ? Number(v.machine_id) : null, notes: v.notes || null } }),
    { invalidate: [["loans"], ["emis-due"]], success: t("finance.loan_added"), onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("finance.add_loan")} className="max-w-xl"
      footer={<Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("common.save")}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("finance.lender")}><Input {...form.register("lender", { required: true, minLength: 2 })} /></Field>
        <Field label={t("finance.machine")}><Select {...form.register("machine_id")}><option value="">—</option>{machines.data?.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</Select></Field>
        <Field label={t("finance.principal")}><Input type="number" min={1} {...form.register("principal", { required: true })} /></Field>
        <Field label={t("finance.rate_pct")}><Input type="number" step="0.01" min={0} {...form.register("annual_rate_pct", { required: true })} /></Field>
        <Field label={t("finance.tenure")}><Input type="number" min={1} max={360} {...form.register("tenure_months", { required: true })} /></Field>
        <Field label={t("finance.start_date")}><Input type="date" {...form.register("start_date", { required: true })} /></Field>
        <Field label={t("common.notes")} className="sm:col-span-2"><Textarea rows={2} {...form.register("notes")} /></Field>
        <Card className="bg-accent-soft p-3 text-center sm:col-span-2"><p className="text-xs text-muted-foreground">{t("finance.emi")}</p><p className="text-lg font-bold">{fmtINR(emi.toFixed(2))}</p></Card>
      </div>
    </Dialog>
  );
}

function LoanDetail({ id, onClose, onPay, paying }: { id: number; onClose: () => void; onPay: (id: number) => void; paying: boolean }) {
  const { t } = useTranslation();
  const loan = useQuery({ queryKey: ["loan", id], queryFn: () => api<Loan>(`/loans/${id}`) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={loan.data ? `${loan.data.lender} · ${fmtINR(loan.data.principal)}` : t("common.loading")} className="max-w-2xl">
      <QueryState q={loan}>
        {(l) => (
          <div className="max-h-[60vh] overflow-y-auto">
            <Table head={["#", t("finance.due_date"), t("common.amount"), t("common.status"), ""]}>
              {l.emis.map((e) => (
                <tr key={e.id}>
                  <Td>{e.installment_no}</Td><Td>{fmtDate(e.due_date)}</Td><Td>{fmtINR(e.amount)}</Td>
                  <Td>{e.status === "paid" ? <StatusBadge status="paid" /> : <Badge tone={e.due_date < todayIST() ? "danger" : "accent"}>{e.due_date < todayIST() ? t("status.overdue") : t("status.due")}</Badge>}</Td>
                  <Td className="text-right">{e.status === "due" && <Button size="sm" variant="secondary" loading={paying} onClick={() => onPay(e.id)}>{t("finance.pay_emi")}</Button>}</Td>
                </tr>
              ))}
            </Table>
          </div>
        )}
      </QueryState>
    </Dialog>
  );
}

/* ---------------- subsidy ---------------- */
const NEXT: Record<string, string[]> = { applied: ["under_review", "rejected"], under_review: ["approved", "rejected"], approved: ["received"], received: [], rejected: [] };
const STEPS = ["applied", "under_review", "approved", "received"];

function Subsidy() {
  const { t } = useTranslation();
  const machines = byId(useMachines().data);
  const [adding, setAdding] = React.useState(false);
  const [moving, setMoving] = React.useState<{ c: Claim; to: string } | null>(null);
  const claims = useQuery({ queryKey: ["subsidies"], queryFn: () => api<Claim[]>("/subsidies") });
  const upload = useAct(({ id, file }: { id: number; file: File }) => { const fd = new FormData(); fd.append("file", file); return api(`/subsidies/${id}/documents`, { form: fd }); },
    { invalidate: [["subsidies"]], success: t("finance.doc_uploaded") });
  const pending = claims.data?.filter((c) => ["applied", "under_review", "approved"].includes(c.status)).reduce((s, c) => s + Number(c.claim_amount), 0) ?? 0;
  const received = claims.data?.reduce((s, c) => s + Number(c.amount_received), 0) ?? 0;
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label={t("finance.subsidy_pending")} value={fmtINR(pending)} tone="accent" />
        <StatCard label={t("finance.subsidy_received")} value={fmtINR(received)} tone="success" />
        <Card className="flex items-center justify-center p-4"><Button onClick={() => setAdding(true)}><Plus /> {t("finance.add_claim")}</Button></Card>
      </div>
      <QueryState q={claims} empty={(d) => d.length === 0}>
        {(d) => (
          <div className="grid gap-3">
            {d.map((c) => (
              <Card key={c.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{c.scheme}</p>
                    <p className="text-sm text-muted-foreground">{machines[c.machine_id]?.name} · {t("finance.cost")} {fmtINR(c.machine_cost)} · {fmtNum(c.subsidy_pct)}%</p>
                  </div>
                  <div className="text-right">
                    <p className="text-lg font-bold">{fmtINR(c.claim_amount)}</p>
                    <StatusBadge status={c.status} />
                  </div>
                </div>
                <ol className="mt-3 flex flex-wrap gap-2 text-xs">
                  {(c.status === "rejected" ? [...Object.keys(c.status_dates)] : STEPS).map((s) => (
                    <li key={s} className={cn("rounded-full border px-2 py-1", c.status_dates[s] ? "border-primary/40 bg-primary-soft text-primary" : "text-muted-foreground")}>
                      {t(`status.${s}`)}{c.status_dates[s] && ` · ${fmtDate(c.status_dates[s])}`}
                    </li>
                  ))}
                </ol>
                {Number(c.amount_received) > 0 && <p className="mt-2 text-sm text-success">{t("finance.received_amt", { amt: fmtINR(c.amount_received) })}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {NEXT[c.status].map((to) => <Button key={to} size="sm" variant={to === "rejected" ? "ghost" : "secondary"} onClick={() => setMoving({ c, to })}>{t("finance.move_to", { s: t(`status.${to}`) })}</Button>)}
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-3 py-1.5 text-xs hover:bg-muted">
                    <FileUp className="size-4" /> {t("finance.upload_doc")}
                    <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate({ id: c.id, file: f }); e.target.value = ""; }} />
                  </label>
                  {c.document_urls.map((doc, i) => <a key={i} href={doc.url} target="_blank" rel="noreferrer" className="text-xs text-primary underline">{doc.name}</a>)}
                </div>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      {adding && <ClaimForm onClose={() => setAdding(false)} />}
      {moving && <MoveClaim c={moving.c} to={moving.to} onClose={() => setMoving(null)} />}
    </div>
  );
}

function ClaimForm({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const machines = useMachines();
  type V = { machine_id: string; scheme: string; machine_cost: string; subsidy_pct: string; applied_on: string; notes: string };
  const form = useForm<V>({ defaultValues: { subsidy_pct: "40", applied_on: todayIST() } });
  const claim = Number(form.watch("machine_cost") || 0) * Number(form.watch("subsidy_pct") || 0) / 100;
  const save = useAct((v: V) => api("/subsidies", { body: { ...v, machine_id: Number(v.machine_id), notes: v.notes || null } }),
    { invalidate: [["subsidies"]], success: t("finance.claim_added"), onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("finance.add_claim")} className="max-w-xl"
      footer={<Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("common.save")}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("finance.machine")}><Select {...form.register("machine_id", { required: true })}><option value="">{t("common.choose")}</option>{machines.data?.map((m) => <option key={m.id} value={m.id}>{m.code} · {m.name}</option>)}</Select></Field>
        <Field label={t("finance.scheme")}><Input placeholder="SMAM" {...form.register("scheme", { required: true, minLength: 3 })} /></Field>
        <Field label={t("finance.cost")}><Input type="number" min={1} {...form.register("machine_cost", { required: true })} /></Field>
        <Field label={t("finance.subsidy_pct")}><Input type="number" min={1} max={100} {...form.register("subsidy_pct", { required: true })} /></Field>
        <Field label={t("finance.applied_on")}><Input type="date" {...form.register("applied_on", { required: true })} /></Field>
        <Card className="bg-accent-soft p-3 text-center"><p className="text-xs text-muted-foreground">{t("finance.claim_amount")}</p><p className="text-lg font-bold">{fmtINR(claim)}</p></Card>
        <Field label={t("common.notes")} className="sm:col-span-2"><Textarea rows={2} {...form.register("notes")} /></Field>
      </div>
    </Dialog>
  );
}

function MoveClaim({ c, to, onClose }: { c: Claim; to: string; onClose: () => void }) {
  const { t } = useTranslation();
  const form = useForm<{ on: string; amount_received: string; notes: string }>({ defaultValues: { on: todayIST(), amount_received: c.claim_amount } });
  const save = useAct((v: { on: string; amount_received: string; notes: string }) => api(`/subsidies/${c.id}/status`, {
    body: { status: to, on: v.on, amount_received: to === "received" ? v.amount_received : null, notes: v.notes || null },
  }), { invalidate: [["subsidies"]], onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("finance.move_to", { s: t(`status.${to}`) })} description={c.scheme}
      footer={<Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("common.save")}</Button>}>
      <div className="grid gap-3">
        <Field label={t("common.date")}><Input type="date" {...form.register("on", { required: true })} /></Field>
        {to === "received" && <Field label={t("finance.amount_received")}><Input type="number" min={0} step="0.01" {...form.register("amount_received", { required: true })} /></Field>}
        <Field label={t("common.notes")}><Textarea rows={2} {...form.register("notes")} /></Field>
      </div>
    </Dialog>
  );
}
