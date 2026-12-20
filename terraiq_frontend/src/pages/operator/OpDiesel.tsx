import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Fuel } from "lucide-react";
import { api, errorText } from "@/lib/api";
import i18n from "@/lib/i18n";
import { useMachines } from "@/lib/queries";
import { fmtTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { PhotoInput } from "@/components/PhotoInput";
import type { OpJob } from "./opTypes";

type F = { machine_id: string; booking_id: string; litres: string; amount: string; meter_reading: string };

export default function OpDiesel() {
  const { t } = useTranslation();
  const jobs = useQuery({ queryKey: ["opJobs"], queryFn: () => api<OpJob[]>("/op/jobs") });
  const machines = useMachines();
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const form = useForm<F>();
  React.useEffect(() => {
    const first = jobs.data?.[0];
    if (first && !form.getValues("machine_id")) {
      form.setValue("machine_id", String(first.machine_id));
      form.setValue("meter_reading", String(Number(first.machine_engine_hours)));
    }
  }, [jobs.data, form]);
  const mid = Number(form.watch("machine_id"));
  const myMachineIds = new Set(jobs.data?.map((j) => j.machine_id));
  const sorted = [...(machines.data ?? [])].filter((m) => m.type === "tractor" || m.type === "harvester").sort((a, b) => Number(myMachineIds.has(b.id)) - Number(myMachineIds.has(a.id)));

  const submit = form.handleSubmit(async (v) => {
    setBusy(true);
    const fd = new FormData();
    fd.append("machine_id", v.machine_id);
    if (v.booking_id) fd.append("booking_id", v.booking_id);
    fd.append("litres", v.litres);
    fd.append("amount", v.amount);
    fd.append("meter_reading", v.meter_reading);
    if (photo) fd.append("photo", photo);
    try { await api("/diesel", { form: fd }); toast.success(t("diesel.saved")); form.reset({ machine_id: v.machine_id, booking_id: "", litres: "", amount: "", meter_reading: "" }); setPhoto(null); }
    catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  });

  return (
    <div>
      <h1 className="mb-4 flex items-center gap-2.5 font-display text-[28px] font-semibold tracking-tight [&_svg]:size-7"><Fuel className="text-primary" /> {t("diesel.title")}</h1>
      <Card className="flex flex-col gap-4 p-4">
        <Field label={t("bookings.machine")}>
          <Select className="h-12 text-base" {...form.register("machine_id", { required: true })}>
            <option value="">{t("common.choose")}</option>
            {sorted.map((m) => <option key={m.id} value={m.id}>{m.code} · {t(`machine_type.${m.type}`)}</option>)}
          </Select>
        </Field>
        <Field label={`${t("diesel.job")} (${t("common.optional")})`}>
          <Select className="h-12 text-base" {...form.register("booking_id")}>
            <option value="">—</option>
            {jobs.data?.filter((j) => j.machine_id === mid).map((j) => <option key={j.booking_id} value={j.booking_id}>{fmtTime(j.scheduled_start)} · {j.farmer_name} · {i18n.language === "hi" ? j.service_hi : j.service_en}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("diesel.litres")}><Input type="number" step="0.1" inputMode="decimal" className="h-12 text-lg" {...form.register("litres", { required: true })} /></Field>
          <Field label={t("diesel.amount")}><Input type="number" step="1" inputMode="decimal" className="h-12 text-lg" {...form.register("amount", { required: true })} /></Field>
        </div>
        <Field label={t("diesel.meter")}><Input type="number" step="0.1" inputMode="decimal" className="h-12 text-lg" {...form.register("meter_reading", { required: true })} /></Field>
        <div><p className="mb-1.5 text-sm font-medium">{t("diesel.photo")} ({t("common.optional")})</p><PhotoInput value={photo} onChange={setPhoto} /></div>
        <Button size="xl" loading={busy} onClick={submit}>{t("common.save")}</Button>
      </Card>
    </div>
  );
}
