import * as React from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { Ban, CalendarClock, CheckCheck, Download, FilePlus2, Files, IndianRupee } from "lucide-react";
import { api, download, type Page } from "@/lib/api";
import { byId, useAct, useVillages } from "@/lib/queries";
import { fmtDate, fmtDateTime, fmtINR, fmtNum, todayIST } from "@/lib/format";
import { nameOf } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, SearchInput, Table, Tabs, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import type { OpJob } from "@/pages/operator/opTypes";

type Unbilled = { farmer_id: number; farmer_name: string; phone: string | null; village_id: number; jobs: number; tools: number; amount: string };
export type Invoice = {
  id: number; number: string; farmer_id: number; issue_date: string; subtotal: string; discount_total: string; gst_amount: string;
  total: string; amount_paid: string; status: string; last_reminder_on: string | null; notes: string | null; farmer_name: string;
  farmer_phone: string | null; balance: string;
};
type Item = {
  id: number; line_type: string; service_date: string; description: string; field_name: string | null; qty: string; unit: string;
  rate: string; stuck_minutes: number; discount_pct: string; discount_amount: string; amount: string;
};
export type Payment = { id: number; invoice_id: number; farmer_id: number; amount: string; method: string; reference: string | null; paid_at: string };
type Promise_ = { id: number; promised_date: string; note: string | null; status: string };
type InvoiceDetail = Invoice & { items: Item[]; payments: Payment[]; promises: Promise_[] };

export default function Billing() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("to_bill");
  const [openId, setOpenId] = React.useState<number | null>(null);
  const unbilled = useQuery({ queryKey: ["unbilled"], queryFn: () => api<{ items: Unbilled[] }>("/billing/unbilled") });
  const waiting = useQuery({ queryKey: ["jobs-waiting"], queryFn: () => api<OpJob[]>("/jobs", { query: { status: "ended" } }) });
  const billAll = useAct(() => api<{ created: number }>("/invoices/bill-all", { method: "POST" }), {
    invalidate: [["unbilled"], ["invoices"], ["dues"]], success: t("billing.bills_made"),
  });
  const toBillTotal = unbilled.data?.items.reduce((s, x) => s + Number(x.amount), 0) ?? 0;

  return (
    <div>
      <PageHeader title={t("nav.billing")} subtitle={t("billing.subtitle")}
        actions={<Button disabled={!unbilled.data?.items.length} loading={billAll.isPending} onClick={() => billAll.mutate(undefined)}><Files /> {t("billing.bill_all")}</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard label={t("billing.to_bill")} value={fmtINR(toBillTotal)} hint={t("billing.farmers_n", { n: unbilled.data?.items.length ?? 0 })} tone="accent" onClick={() => setTab("to_bill")} />
        <StatCard label={t("billing.waiting_ok")} value={waiting.data?.length ?? 0} tone="warning" onClick={() => setTab("waiting")} />
        <StatCard label={t("billing.gst")} value={t("billing.gst_exempt")} tone="success" />
      </div>
      <Tabs value={tab} onValueChange={setTab} tabs={[
        { value: "to_bill", label: t("billing.tab_to_bill") }, { value: "waiting", label: t("billing.tab_waiting") }, { value: "invoices", label: t("billing.tab_invoices") },
      ]} />
      {tab === "to_bill" && <ToBill q={unbilled} onOpen={setOpenId} />}
      {tab === "waiting" && <Waiting q={waiting} />}
      {tab === "invoices" && <Invoices onOpen={setOpenId} />}
      {openId && <InvoiceDialog id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function ToBill({ q, onOpen }: { q: UseQueryResult<{ items: Unbilled[] }>; onOpen: (id: number) => void }) {
  const { t } = useTranslation();
  const villages = byId(useVillages().data);
  const make = useAct((fid: number) => api<InvoiceDetail>("/invoices", { body: { farmer_id: fid } }), {
    invalidate: [["unbilled"], ["invoices"], ["dues"]], success: t("billing.bill_made"), onSuccess: (r) => onOpen(r.id),
  });
  return (
    <QueryState q={q} empty={(d) => d.items.length === 0} emptyHint={t("billing.nothing_to_bill")}>
      {(d) => (
        <Table head={[t("requests.farmer"), t("common.village"), t("billing.jobs"), t("billing.tools"), t("common.amount"), ""]}>
          {d.items.map((x) => (
            <tr key={x.farmer_id}>
              <Td className="font-medium">{x.farmer_name}<p className="text-xs text-muted-foreground">{x.phone}</p></Td>
              <Td>{nameOf(villages[x.village_id])}</Td>
              <Td>{x.jobs}</Td>
              <Td>{x.tools}</Td>
              <Td className="font-semibold tabular-nums">{fmtINR(x.amount)}</Td>
              <Td className="text-right">
                <Button size="sm" loading={make.isPending && make.variables === x.farmer_id} onClick={() => make.mutate(x.farmer_id)}><FilePlus2 /> {t("billing.make_bill")}</Button>
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </QueryState>
  );
}

function Waiting({ q }: { q: UseQueryResult<OpJob[]> }) {
  const { t, i18n } = useTranslation();
  const [job, setJob] = React.useState<OpJob | null>(null);
  const form = useForm<{ reason: string }>();
  const confirm = useAct((v: { reason: string }) => api(`/jobs/${job!.booking_id}/staff-confirm`, { body: v }), {
    invalidate: [["jobs-waiting"], ["unbilled"]], success: t("billing.confirmed"), onSuccess: () => { setJob(null); form.reset(); },
  });
  return (
    <>
      <QueryState q={q} empty={(d) => d.length === 0} emptyHint={t("billing.none_waiting")}>
        {(d) => (
          <Table head={[t("requests.farmer"), t("requests.service"), t("billing.machine"), t("billing.ended"), t("billing.qty"), t("common.amount"), ""]}>
            {d.map((j) => (
              <tr key={j.booking_id}>
                <Td className="font-medium">{j.farmer_name}<p className="text-xs text-muted-foreground">{j.farmer_phone ?? t("billing.no_phone")}</p></Td>
                <Td>{i18n.language === "hi" ? j.service_hi : j.service_en}<p className="text-xs text-muted-foreground">{j.field_name}</p></Td>
                <Td>{j.machine_code}</Td>
                <Td>{fmtDateTime(j.job?.ended_at)}</Td>
                <Td>{fmtNum(j.job?.billable_qty)} {t(`units.${j.unit}`)}{j.job?.acre_mismatch && <Badge tone="warning" className="ml-1">{t("op.acre_mismatch")}</Badge>}</Td>
                <Td className="font-semibold">{fmtINR(j.job?.amount)}</Td>
                <Td className="text-right"><Button size="sm" variant="secondary" onClick={() => setJob(j)}><CheckCheck /> {t("billing.staff_confirm")}</Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
      {job && (
        <Dialog open onOpenChange={(o) => !o && setJob(null)} title={t("billing.staff_confirm")} description={`${job.farmer_name} · ${fmtINR(job.job?.amount)}`}
          footer={<Button loading={confirm.isPending} onClick={form.handleSubmit((v) => confirm.mutate(v))}>{t("common.confirm")}</Button>}>
          <p className="mb-3 text-sm text-muted-foreground">{t("billing.staff_confirm_hint")}</p>
          <Field label={t("common.reason")} error={form.formState.errors.reason && t("validation.min_reason")}>
            <Textarea rows={2} placeholder={t("billing.reason_ph")} {...form.register("reason", { required: true, minLength: 3 })} />
          </Field>
        </Dialog>
      )}
    </>
  );
}

function Invoices({ onOpen }: { onOpen: (id: number) => void }) {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState("");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(1);
  const list = useQuery({ queryKey: ["invoices", status, q, page], queryFn: () => api<Page<Invoice>>("/invoices", { query: { status, q, page } }) });
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <Tabs value={status} onValueChange={(v) => { setStatus(v); setPage(1); }} tabs={["", "unpaid", "partial", "paid", "void"].map((s) => ({ value: s, label: s ? t(`status.${s}`) : t("common.all") }))} />
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} className="w-full sm:w-64" placeholder={t("billing.search")} />
      </div>
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("billing.number"), t("common.date"), t("requests.farmer"), t("common.total"), t("billing.paid"), t("billing.balance"), t("common.status")]}>
              {d.items.map((x) => (
                <tr key={x.id} className="cursor-pointer hover:bg-muted/50" onClick={() => onOpen(x.id)}>
                  <Td className="font-mono text-xs font-semibold">{x.number}</Td>
                  <Td>{fmtDate(x.issue_date)}</Td>
                  <Td>{x.farmer_name}<p className="text-xs text-muted-foreground">{x.farmer_phone}</p></Td>
                  <Td className="tabular-nums">{fmtINR(x.total)}</Td>
                  <Td className="tabular-nums text-success">{fmtINR(x.amount_paid)}</Td>
                  <Td className="tabular-nums font-semibold">{Number(x.balance) ? <span className="text-destructive">{fmtINR(x.balance)}</span> : "—"}</Td>
                  <Td><StatusBadge status={x.status} /></Td>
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

export function InvoiceDialog({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const [mode, setMode] = React.useState<"" | "pay" | "promise" | "void">("");
  const inv = useQuery({ queryKey: ["invoice", id], queryFn: () => api<InvoiceDetail>(`/invoices/${id}`) });
  const inval = [["invoices"], ["invoice"], ["dues"], ["payments"]];
  const payForm = useForm<{ amount: string; method: "cash" | "upi"; reference: string }>({ defaultValues: { method: "cash" } });
  const promForm = useForm<{ promised_date: string; note: string }>({ defaultValues: { promised_date: todayIST(15) } });
  const voidForm = useForm<{ reason: string }>();
  const after = () => { setMode(""); void inv.refetch(); };
  const pay = useAct((v: { amount: string; method: string; reference: string }) => api(`/invoices/${id}/payments`, { body: { amount: v.amount, method: v.method, reference: v.reference || null } }),
    { invalidate: inval, success: t("billing.payment_saved"), onSuccess: () => { payForm.reset({ method: "cash" }); after(); } });
  const promise = useAct((v: { promised_date: string; note: string }) => api(`/invoices/${id}/promise`, { body: { promised_date: v.promised_date, note: v.note || null } }),
    { invalidate: inval, success: t("billing.promise_saved"), onSuccess: after });
  const voidIt = useAct((v: { reason: string }) => api(`/invoices/${id}/void`, { body: v }),
    { invalidate: [...inval, ["unbilled"]], success: t("billing.voided"), onSuccess: after });
  const method = payForm.watch("method");
  const d = inv.data;
  const open = d && (d.status === "unpaid" || d.status === "partial");

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={d ? `${t("billing.bill")} ${d.number}` : t("common.loading")}
      description={d ? `${d.farmer_name} · ${fmtDate(d.issue_date)}` : undefined} className="max-w-3xl"
      footer={d && (
        <div className="flex w-full flex-wrap justify-between gap-2">
          <Button variant="outline" onClick={() => void download(`/invoices/${id}/pdf`, `${d.number}.pdf`)}><Download /> PDF</Button>
          <div className="flex flex-wrap gap-2">
            {d.status === "unpaid" && Number(d.amount_paid) === 0 && <Button variant="ghost" onClick={() => setMode("void")}><Ban /> {t("billing.void")}</Button>}
            {open && <Button variant="secondary" onClick={() => setMode("promise")}><CalendarClock /> {t("billing.promise")}</Button>}
            {open && <Button onClick={() => { payForm.setValue("amount", d.balance); setMode("pay"); }}><IndianRupee /> {t("billing.take_payment")}</Button>}
          </div>
        </div>
      )}>
      <QueryState q={inv}>
        {(d) => (
          <div className="grid gap-4">
            <Table head={[t("common.date"), t("billing.item"), t("billing.qty"), t("billing.rate"), t("billing.discount"), t("common.amount")]}>
              {d.items.map((i) => (
                <tr key={i.id}>
                  <Td>{fmtDate(i.service_date)}</Td>
                  <Td>{i.description}{i.field_name && <p className="text-xs text-muted-foreground">{i.field_name}{i.stuck_minutes ? ` · ${t("billing.stuck_n", { n: i.stuck_minutes })}` : ""}</p>}</Td>
                  <Td>{fmtNum(i.qty, 3)} {t(`units.${i.unit}`, { defaultValue: i.unit })}</Td>
                  <Td>{fmtINR(i.rate)}</Td>
                  <Td>{Number(i.discount_amount) ? `${fmtNum(i.discount_pct)}% · −${fmtINR(i.discount_amount)}` : "—"}</Td>
                  <Td className="text-right font-medium tabular-nums">{fmtINR(i.amount)}</Td>
                </tr>
              ))}
            </Table>
            <Card className="ml-auto grid w-full max-w-sm grid-cols-2 gap-y-1 p-3 text-sm">
              <span className="text-muted-foreground">{t("billing.subtotal")}</span><span className="text-right tabular-nums">{fmtINR(d.subtotal)}</span>
              <span className="text-muted-foreground">{t("billing.discount")}</span><span className="text-right tabular-nums">−{fmtINR(d.discount_total)}</span>
              <span className="text-muted-foreground">{t("billing.gst_line")}</span><span className="text-right tabular-nums">{fmtINR(d.gst_amount)}</span>
              <span className="font-semibold">{t("common.total")}</span><span className="text-right font-semibold tabular-nums">{fmtINR(d.total)}</span>
              <span className="text-muted-foreground">{t("billing.paid")}</span><span className="text-right tabular-nums text-success">{fmtINR(d.amount_paid)}</span>
              <span className="font-semibold">{t("billing.balance")}</span><span className="text-right font-semibold tabular-nums text-destructive">{fmtINR(d.balance)}</span>
              <span className="col-span-2 mt-1"><StatusBadge status={d.status} /></span>
            </Card>
            {d.payments.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-semibold">{t("billing.payments")}</p>
                {d.payments.map((p) => <p key={p.id} className="text-sm">{fmtDateTime(p.paid_at)} · {t(`billing.method_${p.method}`)} {p.reference && `(${p.reference})`} · <b>{fmtINR(p.amount)}</b></p>)}
              </div>
            )}
            {d.promises.length > 0 && (
              <div>
                <p className="mb-1 text-sm font-semibold">{t("billing.promises")}</p>
                {d.promises.map((p) => <p key={p.id} className="flex items-center gap-2 text-sm">{fmtDate(p.promised_date)} {p.note && `· ${p.note}`} <StatusBadge status={p.status} /></p>)}
              </div>
            )}
            {mode === "pay" && (
              <Card className="grid gap-3 bg-primary-soft/40 p-3 sm:grid-cols-4">
                <Field label={t("common.amount")}><Input type="number" step="0.01" min={1} max={Number(d.balance)} {...payForm.register("amount", { required: true })} /></Field>
                <Field label={t("billing.method")}><Select {...payForm.register("method")}><option value="cash">{t("billing.method_cash")}</option><option value="upi">{t("billing.method_upi")}</option></Select></Field>
                <Field label={t("billing.reference")}><Input placeholder={method === "upi" ? t("billing.utr_ph") : t("common.optional")} {...payForm.register("reference", { required: method === "upi" })} /></Field>
                <div className="flex items-end"><Button className="w-full" loading={pay.isPending} onClick={payForm.handleSubmit((v) => pay.mutate(v))}>{t("common.save")}</Button></div>
              </Card>
            )}
            {mode === "promise" && (
              <Card className="grid gap-3 bg-accent-soft/60 p-3 sm:grid-cols-3">
                <Field label={t("billing.promise_date")}><Input type="date" min={todayIST()} {...promForm.register("promised_date", { required: true })} /></Field>
                <Field label={t("common.notes")}><Input placeholder={t("billing.promise_ph")} {...promForm.register("note")} /></Field>
                <div className="flex items-end"><Button className="w-full" loading={promise.isPending} onClick={promForm.handleSubmit((v) => promise.mutate(v))}>{t("common.save")}</Button></div>
              </Card>
            )}
            {mode === "void" && (
              <Card className="grid gap-3 bg-destructive-soft/50 p-3 sm:grid-cols-[1fr_auto]">
                <Field label={t("common.reason")}><Input {...voidForm.register("reason", { required: true, minLength: 3 })} /></Field>
                <div className="flex items-end"><Button variant="destructive" loading={voidIt.isPending} onClick={voidForm.handleSubmit((v) => voidIt.mutate(v))}>{t("billing.void")}</Button></div>
              </Card>
            )}
          </div>
        )}
      </QueryState>
    </Dialog>
  );
}
