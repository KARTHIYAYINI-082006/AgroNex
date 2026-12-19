import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { CalendarClock, CloudRain, Hourglass, X } from "lucide-react";
import { api, type Page } from "@/lib/api";
import type { Booking } from "@/lib/types";
import { byId, useAct, useMachines, useServices, useUsers, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtDateTime, fmtNum, fmtTime, todayIST } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, Table, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { ScheduleDialog } from "@/components/ScheduleDialog";

type ShiftResult = { moved: number[]; failed: { booking_id: number; code: string }[] };

export default function Bookings() {
  const { t } = useTranslation();
  const [day, setDay] = React.useState(todayIST());
  const [status, setStatus] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [moving, setMoving] = React.useState<Booking | null>(null);
  const [acting, setActing] = React.useState<{ b: Booking; kind: "cancel" | "delay" } | null>(null);
  const [rain, setRain] = React.useState(false);
  const smap = byId(useServices().data);
  const vmap = byId(useVillages().data);
  const mmap = byId(useMachines().data);
  const omap = byId(useUsers("operator").data);
  const q = useQuery({
    queryKey: ["bookings", day, status, page],
    queryFn: () => api<Page<Booking>>("/bookings", { query: { on: day || undefined, status, page, page_size: 50 } }),
  });

  return (
    <div>
      <PageHeader title={t("nav.bookings")} subtitle={t("bookings.subtitle")} actions={<Button variant="accent" onClick={() => setRain(true)}><CloudRain /> {t("bookings.rain_shift")}</Button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input type="date" className="w-44" value={day} onChange={(e) => { setDay(e.target.value); setPage(1); }} />
        <Select className="w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">{t("common.all")}</option>
          {["active", "scheduled", "in_progress", "delayed", "completed", "cancelled"].map((s) => <option key={s} value={s}>{t(`bookings.status_${s}`)}</option>)}
        </Select>
        <Button variant="ghost" onClick={() => setDay("")}>{t("bookings.all_dates")}</Button>
      </div>
      <QueryState q={q} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("bookings.when"), t("requests.farmer"), t("requests.service"), t("bookings.machine"), t("roles.operator"), t("requests.area"), t("bookings.rate"), t("common.status"), ""]}>
              {d.items.map((b) => (
                <tr key={b.id} className="hover:bg-muted/40">
                  <Td className="whitespace-nowrap"><p>{fmtDateTime(b.scheduled_start)}</p><p className="text-xs text-muted-foreground">→ {fmtTime(b.scheduled_end)} · {t("board.travel")} {b.travel_minutes} {t("units.minutes")}</p></Td>
                  <Td><p className="font-medium">{b.farmer_name}</p><p className="text-xs text-muted-foreground">{nameOf(vmap[b.village_id])} · {b.field_name}</p></Td>
                  <Td>{nameOf(smap[b.service_id])}</Td>
                  <Td>{mmap[b.machine_id]?.code}{b.implement_id && <span className="text-xs text-muted-foreground"> + {mmap[b.implement_id]?.code}</span>}</Td>
                  <Td>{omap[b.operator_id]?.name}</Td>
                  <Td className="tabular-nums">{fmtNum(b.est_acres)}</Td>
                  <Td>{Number(b.discount_pct) > 0 ? <Badge tone="success">−{fmtNum(b.discount_pct)}%</Badge> : "—"}</Td>
                  <Td>
                    <StatusBadge status={b.status} />
                    {b.job_status && <StatusBadge status={b.job_status} className="ml-1" />}
                    {b.delay_reason && <p className="mt-1 max-w-40 truncate text-xs text-warning" title={b.delay_reason}>{b.delay_reason}</p>}
                  </Td>
                  <Td className="whitespace-nowrap text-right">
                    {(b.status === "scheduled" || b.status === "delayed") && <>
                      <Button size="icon" variant="ghost" title={t("bookings.reschedule")} onClick={() => setMoving(b)}><CalendarClock /></Button>
                      {b.status === "scheduled" && <Button size="icon" variant="ghost" title={t("bookings.mark_delayed")} onClick={() => setActing({ b, kind: "delay" })}><Hourglass /></Button>}
                      <Button size="icon" variant="ghost" title={t("bookings.cancel")} onClick={() => setActing({ b, kind: "cancel" })}><X /></Button>
                    </>}
                  </Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
      {moving && <ScheduleDialog booking={moving} onClose={() => setMoving(null)} />}
      {acting && <ReasonAction {...acting} onClose={() => setActing(null)} />}
      {rain && <RainShift onClose={() => setRain(false)} defaultDate={day || todayIST()} />}
    </div>
  );
}

function ReasonAction({ b, kind, onClose }: { b: Booking; kind: "cancel" | "delay"; onClose: () => void }) {
  const { t } = useTranslation();
  const form = useForm<{ reason: string; requeue: boolean }>({ defaultValues: { requeue: true } });
  const act = useAct((v: { reason: string; requeue: boolean }) => api(`/bookings/${b.id}/${kind}`, { body: v }), {
    invalidate: [["bookings"], ["board"], ["queue"], ["requests"]], onSuccess: onClose,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={kind === "cancel" ? t("bookings.cancel") : t("bookings.mark_delayed")}
      description={kind === "delay" ? t("bookings.delay_hint") : undefined}
      footer={<Button variant={kind === "cancel" ? "destructive" : "default"} loading={act.isPending} onClick={form.handleSubmit((v) => act.mutate(v))}>{t("common.confirm")}</Button>}>
      <div className="grid gap-3">
        <Field label={t("common.reason")} error={form.formState.errors.reason && t("validation.min_reason")}><Textarea {...form.register("reason", { required: true, minLength: 3 })} /></Field>
        {kind === "cancel" && <Checkbox label={t("bookings.requeue")} {...form.register("requeue")} />}
      </div>
    </Dialog>
  );
}

function RainShift({ onClose, defaultDate }: { onClose: () => void; defaultDate: string }) {
  const { t } = useTranslation();
  const [result, setResult] = React.useState<ShiftResult | null>(null);
  const form = useForm<{ date: string; days: string; reason: string }>({ defaultValues: { date: defaultDate, days: "1", reason: t("bookings.rain_default_reason") } });
  const shift = useAct((v: { date: string; days: string; reason: string }) => api<ShiftResult>("/bookings/shift", { body: { date: v.date, days: Number(v.days), reason: v.reason } }), {
    invalidate: [["bookings"], ["board"]], onSuccess: (r) => setResult(r), success: t("bookings.shift_done"),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("bookings.rain_shift")} description={t("bookings.rain_hint")}
      footer={result ? <Button onClick={onClose}>{t("common.close")}</Button> : <Button loading={shift.isPending} onClick={form.handleSubmit((v) => shift.mutate(v))}>{t("bookings.shift_now")}</Button>}>
      {result ? (
        <div className="text-sm">
          <p className="text-success">{t("bookings.shift_moved", { n: result.moved.length })}</p>
          {result.failed.length > 0 && (
            <div className="mt-2 rounded-lg bg-warning-soft p-3">
              <p className="font-medium text-warning">{t("bookings.shift_failed", { n: result.failed.length })}</p>
              <ul className="mt-1 list-disc pl-5">{result.failed.map((f) => <li key={f.booking_id}>#{f.booking_id}: {t(`bookings.err_${f.code}`, { defaultValue: f.code })}</li>)}</ul>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("common.date")}><Input type="date" {...form.register("date", { required: true })} /></Field>
          <Field label={t("bookings.days")}><Input type="number" min={-30} max={30} {...form.register("days", { required: true })} /></Field>
          <Field label={t("common.reason")} className="sm:col-span-2"><Textarea {...form.register("reason", { required: true, minLength: 3 })} /></Field>
        </div>
      )}
    </Dialog>
  );
}
