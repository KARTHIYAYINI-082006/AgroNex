import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { LogIn, LogOut } from "lucide-react";
import { api, type Page } from "@/lib/api";
import type { Farmer } from "@/lib/types";
import { useAct, useServices, useTools } from "@/lib/queries";
import { fmtDate, fmtINR, todayIST } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, SearchInput, Table, Tabs, Td } from "@/components/ui/misc";
import { FarmerPicker } from "@/components/FarmerPicker";
import { PhotoInput } from "@/components/PhotoInput";

type Checkout = {
  id: number; tool_id: number; farmer_id: number; checked_out_at: string; planned_days: number; due_date: string; rate_per_day: string;
  late_fee_per_day: string; deposit: string; out_condition: string; out_photo_url: string | null; returned_at: string | null;
  in_condition: string | null; in_photo_url: string | null; damage_charge: string; late_days: number; rent_amount: string;
  late_amount: string; deposit_deducted: string; deposit_refund: string; excess_damage: string; invoice_id: number | null;
  tool_code: string; tool_type: string; farmer_name: string; farmer_phone: string | null; days_late_now: number;
};

export default function Tools() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("open");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [out, setOut] = React.useState(false);
  const [returning, setReturning] = React.useState<Checkout | null>(null);
  const tools = useTools();
  const list = useQuery({ queryKey: ["checkouts", tab, q, page], queryFn: () => api<Page<Checkout>>("/tool-checkouts", { query: { state: tab, q, page } }) });
  const overdue = useQuery({ queryKey: ["checkouts", "overdue-count"], queryFn: () => api<Page<Checkout>>("/tool-checkouts", { query: { state: "overdue", page_size: 1 } }) });
  const counts = (s: string) => tools.data?.filter((x) => x.status === s).length ?? 0;

  return (
    <div>
      <PageHeader title={t("nav.tools")} subtitle={t("tools.subtitle")} actions={<Button onClick={() => setOut(true)}><LogOut /> {t("tools.check_out")}</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t("status.available")} value={counts("available")} tone="success" />
        <StatCard label={t("status.checked_out")} value={counts("checked_out")} tone="accent" />
        <StatCard label={t("status.overdue")} value={overdue.data?.total ?? 0} tone="danger" onClick={() => setTab("overdue")} />
        <StatCard label={t("status.damaged")} value={counts("damaged")} tone="warning" />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Tabs value={tab} onValueChange={(v) => { setTab(v); setPage(1); }} tabs={["open", "overdue", "returned"].map((x) => ({ value: x, label: t(`tools.tab_${x}`) }))} />
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} className="w-full sm:w-64" placeholder={t("tools.search")} />
      </div>
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={tab === "returned"
              ? [t("tools.tool"), t("requests.farmer"), t("tools.returned"), t("tools.rent"), t("tools.late"), t("tools.damage"), t("tools.refund"), t("tools.to_dues")]
              : [t("tools.tool"), t("requests.farmer"), t("tools.out_on"), t("tools.due"), t("tools.days_late"), t("tools.condition"), ""]}>
              {d.items.map((c) => tab === "returned" ? (
                <tr key={c.id}>
                  <Td className="font-medium">{c.tool_code}<p className="text-xs text-muted-foreground">{t(`tool_type.${c.tool_type}`)}</p></Td>
                  <Td>{c.farmer_name}<p className="text-xs text-muted-foreground">{c.farmer_phone}</p></Td>
                  <Td>{fmtDate(c.returned_at)}<p className="text-xs text-muted-foreground">{c.in_condition}</p></Td>
                  <Td>{fmtINR(c.rent_amount)}</Td>
                  <Td>{c.late_days > 0 ? <span className="text-destructive">{c.late_days} × = {fmtINR(c.late_amount)}</span> : "—"}</Td>
                  <Td>{Number(c.damage_charge) ? fmtINR(c.damage_charge) : "—"}</Td>
                  <Td className="text-success">{fmtINR(c.deposit_refund)}</Td>
                  <Td>{Number(c.excess_damage) ? <span className="text-destructive">{fmtINR(c.excess_damage)}</span> : "—"}</Td>
                </tr>
              ) : (
                <tr key={c.id} className={cn(c.days_late_now > 0 && "bg-destructive-soft/50")}>
                  <Td className="font-medium">{c.tool_code}<p className="text-xs text-muted-foreground">{t(`tool_type.${c.tool_type}`)}</p></Td>
                  <Td>{c.farmer_name}<p className="text-xs text-muted-foreground">{c.farmer_phone}</p></Td>
                  <Td>{fmtDate(c.checked_out_at)}</Td>
                  <Td>{fmtDate(c.due_date)}</Td>
                  <Td>{c.days_late_now > 0 ? <Badge tone="danger">{t("tools.late_days", { n: c.days_late_now })}</Badge> : <Badge tone="success">{t("tools.on_time")}</Badge>}</Td>
                  <Td className="max-w-48 truncate text-xs" title={c.out_condition}>{c.out_condition}</Td>
                  <Td className="text-right"><Button size="sm" onClick={() => setReturning(c)}><LogIn /> {t("tools.check_in")}</Button></Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
      {out && <CheckOut onClose={() => setOut(false)} />}
      {returning && <CheckIn c={returning} onClose={() => setReturning(null)} />}
    </div>
  );
}

function CheckOut({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const tools = useTools("available");
  const svc = useServices().data?.find((s) => s.code === "small_tools");
  const [farmer, setFarmer] = React.useState<Farmer | null>(null);
  const [photo, setPhoto] = React.useState<File | null>(null);
  const form = useForm<{ tool_id: string; planned_days: string; out_condition: string }>({ defaultValues: { planned_days: "2", out_condition: t("tools.default_condition") } });
  const days = Number(form.watch("planned_days") || 0);
  const save = useAct((v: { tool_id: string; planned_days: string; out_condition: string }) => {
    const fd = new FormData();
    fd.append("tool_id", v.tool_id); fd.append("farmer_id", String(farmer!.id)); fd.append("planned_days", v.planned_days); fd.append("out_condition", v.out_condition);
    if (photo) fd.append("photo", photo);
    return api("/tool-checkouts", { form: fd });
  }, { invalidate: [["checkouts"], ["tools"]], onSuccess: onClose, success: t("tools.checked_out") });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("tools.check_out")} className="max-w-xl"
      footer={<Button disabled={!farmer} loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("tools.confirm_out")}</Button>}>
      <div className="grid gap-3">
        <Field label={t("requests.farmer")}><FarmerPicker value={farmer} onChange={setFarmer} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("tools.tool")}><Select {...form.register("tool_id", { required: true })}><option value="">{t("common.choose")}</option>{tools.data?.map((x) => <option key={x.id} value={x.id}>{x.code} · {t(`tool_type.${x.type}`)}</option>)}</Select></Field>
          <Field label={t("tools.planned_days")}><Input type="number" min={1} max={60} {...form.register("planned_days", { required: true })} /></Field>
        </div>
        <Field label={t("tools.condition")}><Textarea rows={2} {...form.register("out_condition", { required: true, minLength: 2 })} /></Field>
        <PhotoInput value={photo} onChange={setPhoto} label={t("tools.condition_photo")} />
        {svc && (
          <Card className="grid grid-cols-3 gap-2 bg-accent-soft p-3 text-center text-sm">
            <div><p className="text-xs text-muted-foreground">{t("tools.rent")}</p><p className="font-semibold">{fmtINR(days * Number(svc.rate))}</p></div>
            <div><p className="text-xs text-muted-foreground">{t("tools.deposit_collect")}</p><p className="font-semibold">{fmtINR(svc.deposit)}</p></div>
            <div><p className="text-xs text-muted-foreground">{t("tools.due")}</p><p className="font-semibold">{fmtDate(new Date(Date.now() + days * 86400000))}</p></div>
          </Card>
        )}
      </div>
    </Dialog>
  );
}

function CheckIn({ c, onClose }: { c: Checkout; onClose: () => void }) {
  const { t } = useTranslation();
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [done, setDone] = React.useState<Checkout | null>(null);
  const form = useForm<{ in_condition: string; damage_charge: string; tool_status: string }>({ defaultValues: { damage_charge: "0", tool_status: "available" } });
  const damage = Number(form.watch("damage_charge") || 0);
  const late = Math.max(0, Math.round((new Date(`${todayIST()}T00:00:00+05:30`).getTime() - new Date(`${c.due_date}T00:00:00+05:30`).getTime()) / 86400000));
  const deducted = Math.min(damage, Number(c.deposit));
  const save = useAct((v: { in_condition: string; damage_charge: string; tool_status: string }) => {
    const fd = new FormData();
    fd.append("in_condition", v.in_condition); fd.append("damage_charge", v.damage_charge || "0"); fd.append("tool_status", v.tool_status);
    if (photo) fd.append("photo", photo);
    return api<Checkout>(`/tool-checkouts/${c.id}/checkin`, { form: fd });
  }, { invalidate: [["checkouts"], ["tools"]], onSuccess: (r) => setDone(r), success: t("tools.checked_in") });
  const rows: [string, string, string?][] = done
    ? [[t("tools.rent"), fmtINR(done.rent_amount)], [t("tools.late_line", { n: done.late_days }), fmtINR(done.late_amount)], [t("tools.damage_from_deposit"), fmtINR(done.deposit_deducted)], [t("tools.refund"), fmtINR(done.deposit_refund), "text-success"], [t("tools.to_dues"), fmtINR(done.excess_damage), "text-destructive"]]
    : [[t("tools.rent"), fmtINR(c.planned_days * Number(c.rate_per_day))], [t("tools.late_line", { n: late }), fmtINR(late * Number(c.late_fee_per_day))], [t("tools.damage_from_deposit"), fmtINR(deducted)], [t("tools.refund"), fmtINR(Number(c.deposit) - deducted), "text-success"], [t("tools.to_dues"), fmtINR(Math.max(0, damage - Number(c.deposit))), "text-destructive"]];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`${t("tools.check_in")} · ${c.tool_code}`} description={`${c.farmer_name} · ${t("tools.due")} ${fmtDate(c.due_date)}`} className="max-w-xl"
      footer={done ? <Button onClick={onClose}>{t("common.close")}</Button> : <Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("tools.confirm_in")}</Button>}>
      <div className="grid gap-3">
        {!done && <>
          <p className="text-sm text-muted-foreground">{t("tools.out_condition")}: {c.out_condition}</p>
          <Field label={t("tools.condition_now")}><Textarea rows={2} {...form.register("in_condition", { required: true, minLength: 2 })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("tools.damage")}><Input type="number" min={0} step="1" {...form.register("damage_charge")} /></Field>
            <Field label={t("tools.tool_status")}><Select {...form.register("tool_status")}><option value="available">{t("status.available")}</option><option value="damaged">{t("status.damaged")}</option></Select></Field>
          </div>
          <PhotoInput value={photo} onChange={setPhoto} label={t("tools.condition_photo")} />
        </>}
        <Card className="p-3">
          <p className="mb-2 text-sm font-semibold">{done ? t("tools.settlement") : t("tools.settlement_preview")}</p>
          <dl className="grid grid-cols-2 gap-y-1 text-sm">
            {rows.map(([k, v, cls]) => <React.Fragment key={k}><dt className="text-muted-foreground">{k}</dt><dd className={cn("text-right font-medium tabular-nums", cls)}>{v}</dd></React.Fragment>)}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">{t("tools.bill_note")}</p>
        </Card>
      </div>
    </Dialog>
  );
}
