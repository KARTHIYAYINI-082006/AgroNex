import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, Flag, Play, RotateCw, ShieldCheck, Square } from "lucide-react";
import { api, errorText } from "@/lib/api";
import i18n from "@/lib/i18n";
import { fmtINR, fmtNum, fmtTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form";
import { QueryState } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { PhotoInput } from "@/components/PhotoInput";
import type { OpJob as Job } from "./opTypes";

export default function OpJob() {
  const { t } = useTranslation();
  const { bid } = useParams({ strict: false }) as { bid: string };
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["opJob", bid], queryFn: () => api<Job>(`/op/jobs/${bid}`) });
  const set = (j: Job) => { qc.setQueryData(["opJob", bid], j); void qc.invalidateQueries({ queryKey: ["opJobs"] }); };

  return (
    <div>
      <Link to="/op" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground"><ArrowLeft className="size-4" /> {t("common.back")}</Link>
      <QueryState q={q}>
        {(j) => (
          <div className="flex flex-col gap-4">
            <Summary j={j} />
            {!j.job && (j.status === "scheduled" || j.status === "delayed") && <StartForm j={j} onDone={set} />}
            {j.job?.status === "started" && <EndForm j={j} onDone={set} />}
            {j.job?.status === "ended" && <Confirm j={j} onDone={set} />}
            {j.job?.status === "confirmed" && (
              <Card className="flex flex-col items-center gap-2 p-6 text-center">
                <CheckCircle2 className="size-14 text-success" />
                <p className="text-lg font-semibold">{t("op.confirmed")}</p>
                <p className="text-sm text-muted-foreground">{j.job.confirmed_via === "staff" ? t("op.confirmed_staff") : t("op.confirmed_farmer")}</p>
              </Card>
            )}
          </div>
        )}
      </QueryState>
    </div>
  );
}

function Summary({ j }: { j: Job }) {
  const { t } = useTranslation();
  const hi = i18n.language === "hi";
  return (
    <Card className="p-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-lg font-semibold">{hi ? j.service_hi : j.service_en}</p>
          <p className="text-sm text-muted-foreground">{fmtTime(j.scheduled_start)} – {fmtTime(j.scheduled_end)}</p>
        </div>
        <StatusBadge status={j.job?.status ?? j.status} />
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t("requests.farmer")}</dt><dd className="font-medium">{j.farmer_name}</dd>
        <dt className="text-muted-foreground">{t("common.phone")}</dt><dd>{j.farmer_phone ? <a className="text-primary" href={`tel:${j.farmer_phone}`}>{j.farmer_phone}</a> : "—"}</dd>
        <dt className="text-muted-foreground">{t("common.village")}</dt><dd>{hi ? j.village_hi : j.village_en}</dd>
        <dt className="text-muted-foreground">{t("requests.field")}</dt><dd>{j.field_name} · {fmtNum(j.field_acres)} {t("units.acres")} <span className="text-muted-foreground">({fmtNum(j.original_value)} {t(`units.${j.original_unit}`)})</span></dd>
        <dt className="text-muted-foreground">{t("bookings.machine")}</dt><dd>{j.machine_code}{j.implement_code ? ` + ${j.implement_code}` : ""}</dd>
        <dt className="text-muted-foreground">{t("masters.rate")}</dt><dd>{fmtINR(j.rate)} / {t(`units.${j.unit}`)}{Number(j.discount_pct) > 0 && <Badge tone="success" className="ml-1">−{fmtNum(j.discount_pct)}%</Badge>}</dd>
      </dl>
    </Card>
  );
}

function StartForm({ j, onDone }: { j: Job; onDone: (j: Job) => void }) {
  const { t } = useTranslation();
  const form = useForm<{ meter_start: string }>({ defaultValues: { meter_start: String(Number(j.machine_engine_hours)) } });
  const [busy, setBusy] = React.useState(false);
  const submit = form.handleSubmit(async (v) => {
    setBusy(true);
    try { onDone(await api<Job>(`/op/jobs/${j.booking_id}/start`, { body: { meter_start: Number(v.meter_start) } })); toast.success(t("op.started")); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  });
  return (
    <Card className="p-4">
      <Field label={t("op.meter_start")} hint={t("op.meter_hint")}>
        <Input type="number" step="0.1" inputMode="decimal" className="h-14 text-2xl" {...form.register("meter_start", { required: true })} />
      </Field>
      <Button size="xl" className="mt-4 w-full" loading={busy} onClick={submit}><Play /> {t("op.start_job")}</Button>
    </Card>
  );
}

type EndF = { meter_end: string; acres_covered: string; stuck_minutes: string; stuck_reason: string; notes: string };

function EndForm({ j, onDone }: { j: Job; onDone: (j: Job) => void }) {
  const { t } = useTranslation();
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const form = useForm<EndF>({ defaultValues: { stuck_minutes: "0", acres_covered: String(Number(j.field_acres)) } });
  const stuck = Number(form.watch("stuck_minutes") || 0);
  const submit = form.handleSubmit(async (v) => {
    if (Number(v.meter_end) < Number(j.job!.meter_start)) { toast.error(t("op.meter_lower")); return; }
    if (!photo) { toast.error(t("op.photo_required")); return; }
    setBusy(true);
    const fd = new FormData();
    fd.append("meter_end", v.meter_end);
    if (v.acres_covered) fd.append("acres_covered", v.acres_covered);
    fd.append("stuck_minutes", String(Number(v.stuck_minutes || 0)));
    if (v.stuck_reason) fd.append("stuck_reason", v.stuck_reason);
    if (v.notes) fd.append("notes", v.notes);
    fd.append("photo", photo);
    try { onDone(await api<Job>(`/op/jobs/${j.booking_id}/end`, { form: fd })); toast.success(t("op.otp_sent")); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  });
  return (
    <Card className="flex flex-col gap-4 p-4">
      <p className="text-sm text-muted-foreground">{t("op.meter_start")}: <span className="font-semibold text-foreground">{fmtNum(j.job!.meter_start, 1)}</span></p>
      <Field label={t("op.meter_end")}><Input type="number" step="0.1" inputMode="decimal" className="h-14 text-2xl" {...form.register("meter_end", { required: true })} /></Field>
      <Field label={t("op.acres_covered")} hint={t("op.acres_hint", { a: fmtNum(j.field_acres) })}>
        <Input type="number" step="0.01" inputMode="decimal" className="h-12 text-lg" {...form.register("acres_covered", { required: j.unit === "acre" })} />
      </Field>
      <Field label={t("op.stuck_minutes")}><Input type="number" inputMode="numeric" className="h-12 text-lg" {...form.register("stuck_minutes")} /></Field>
      {stuck > 0 && <Field label={t("op.stuck_reason")}><Input placeholder={t("op.stuck_reason_ph")} {...form.register("stuck_reason", { required: true })} /></Field>}
      <div>
        <p className="mb-1.5 text-sm font-medium">{t("op.field_photo")}</p>
        <PhotoInput value={photo} onChange={setPhoto} label={t("op.take_field_photo")} />
      </div>
      <Field label={`${t("common.notes")} (${t("common.optional")})`}><Textarea rows={2} {...form.register("notes")} /></Field>
      <Button size="xl" variant="destructive" loading={busy} onClick={submit}><Square /> {t("op.end_job")}</Button>
    </Card>
  );
}

function Confirm({ j, onDone }: { j: Job; onDone: (j: Job) => void }) {
  const { t } = useTranslation();
  const job = j.job!;
  const [otp, setOtp] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const verify = async () => {
    setBusy(true);
    try { onDone(await api<Job>(`/op/jobs/${j.booking_id}/otp/verify`, { body: { otp } })); toast.success(t("op.confirmed")); }
    catch (e) { toast.error(errorText(e)); setOtp(""); } finally { setBusy(false); }
  };
  const resend = async () => {
    try { onDone(await api<Job>(`/op/jobs/${j.booking_id}/otp/send`, { method: "POST" })); toast.success(t("op.otp_sent")); }
    catch (e) { toast.error(errorText(e)); }
  };
  return (
    <Card className="flex flex-col gap-4 p-4">
      <div className="flex items-center gap-2"><ShieldCheck className="size-6 text-primary" /><p className="text-lg font-semibold">{t("op.farmer_confirm")}</p></div>
      {/* Job summary shown in BOTH languages so farmer and operator read the same thing */}
      <div className="grid gap-3 sm:grid-cols-2">
        <SummaryLang j={j} lng="hi" className="bg-primary-soft/60" />
        <SummaryLang j={j} lng="en" className="bg-muted" />
      </div>
      {job.acre_mismatch && <Badge tone="warning" className="w-fit"><Flag className="size-3" /> {t("op.acre_mismatch")}</Badge>}
      {job.photo_url && <img src={job.photo_url} alt="" className="max-h-48 w-full rounded-lg object-cover" />}
      {j.farmer_phone ? (
        <>
          <p className="text-sm text-muted-foreground">{t("op.otp_hint", { phone: j.farmer_phone })}</p>
          <Input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
            placeholder="• • • •" className="h-16 text-center text-3xl tracking-[0.6em]" />
          <Button size="xl" disabled={otp.length !== 4} loading={busy} onClick={() => void verify()}><CheckCircle2 /> {t("op.verify")}</Button>
          <Button variant="outline" onClick={() => void resend()}><RotateCw /> {t("op.resend")} ({job.otp_sent_count})</Button>
        </>
      ) : <p className="rounded-lg bg-warning-soft p-3 text-sm text-warning">{t("op.no_phone_staff")}</p>}
    </Card>
  );
}

/** Job summary in one fixed language (the confirmation screen shows Hindi and English side by side). */
function SummaryLang({ j, lng, className }: { j: Job; lng: "hi" | "en"; className: string }) {
  const tt = i18n.getFixedT(lng);
  const job = j.job!;
  const hrs = (Number(job.meter_end) - Number(job.meter_start)).toFixed(1);
  const unit = tt(j.unit === "hour" ? "units.hours" : "units.acres");
  return (
    <div lang={lng} className={`rounded-lg p-3 text-[15px] ${className}`}>
      <p className="font-semibold">{lng === "hi" ? j.service_hi : j.service_en}</p>
      <p>{tt("op.sum_field")}: {j.field_name} · {lng === "hi" ? j.village_hi : j.village_en}</p>
      <p>{tt("op.sum_meter")}: {fmtNum(job.meter_start, 1)} → {fmtNum(job.meter_end, 1)} ({hrs} {tt("units.hours")})</p>
      {job.acres_covered && <p>{tt("op.sum_area")}: {fmtNum(job.acres_covered)} {tt("units.acres")}</p>}
      {job.stuck_minutes > 0 && <p>{tt("op.sum_stuck")}: {job.stuck_minutes} {tt("units.minutes")} ({job.stuck_reason})</p>}
      <p className="mt-1 text-lg font-semibold">{tt("op.sum_bill")}: {fmtNum(job.billable_qty)} {unit} = {fmtINR(job.amount)}</p>
    </div>
  );
}
