import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { AlertOctagon } from "lucide-react";
import { api, errorText } from "@/lib/api";
import { useMachines } from "@/lib/queries";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Select, Textarea } from "@/components/ui/form";
import { PhotoInput } from "@/components/PhotoInput";
import type { OpJob } from "./opTypes";

type F = { machine_id: string; description: string };

export default function OpBreakdown() {
  const { t } = useTranslation();
  const jobs = useQuery({ queryKey: ["opJobs"], queryFn: () => api<OpJob[]>("/op/jobs") });
  const machines = useMachines();
  const [photo, setPhoto] = React.useState<File | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [done, setDone] = React.useState<number | null>(null);
  const form = useForm<F>();
  React.useEffect(() => {
    const cur = jobs.data?.find((j) => j.status === "in_progress") ?? jobs.data?.[0];
    if (cur && !form.getValues("machine_id")) form.setValue("machine_id", String(cur.machine_id));
  }, [jobs.data, form]);

  const submit = form.handleSubmit(async (v) => {
    setBusy(true);
    const fd = new FormData();
    fd.append("machine_id", v.machine_id);
    fd.append("description", v.description);
    const current = jobs.data?.find((j) => j.machine_id === Number(v.machine_id) && j.status === "in_progress");
    if (current) fd.append("booking_id", String(current.booking_id));
    if (photo) fd.append("photo", photo);
    try {
      const r = await api<{ affected: number }>("/breakdowns", { form: fd });
      setDone(r.affected);
      toast.success(t("breakdown.reported"));
      form.reset({ machine_id: v.machine_id, description: "" }); setPhoto(null);
    } catch (e) { toast.error(errorText(e)); } finally { setBusy(false); }
  });

  return (
    <div>
      <h1 className="mb-4 flex items-center gap-2.5 font-display text-[28px] font-semibold tracking-tight [&_svg]:size-7"><AlertOctagon className="text-destructive" /> {t("breakdown.title")}</h1>
      {done !== null && <Card className="mb-3 bg-success-soft p-3 text-sm text-success">{t("breakdown.done", { n: done })}</Card>}
      <Card className="flex flex-col gap-4 p-4">
        <Field label={t("bookings.machine")}>
          <Select className="h-12 text-base" {...form.register("machine_id", { required: true })}>
            <option value="">{t("common.choose")}</option>
            {machines.data?.filter((m) => m.status !== "retired").map((m) => <option key={m.id} value={m.id}>{m.code} · {t(`machine_type.${m.type}`)}</option>)}
          </Select>
        </Field>
        <Field label={t("breakdown.what")} error={form.formState.errors.description && t("validation.required")}>
          <Textarea rows={3} className="text-base" placeholder={t("breakdown.what_ph")} {...form.register("description", { required: true, minLength: 3 })} />
        </Field>
        <div><p className="mb-1.5 text-sm font-medium">{t("common.photo")} ({t("common.optional")})</p><PhotoInput value={photo} onChange={setPhoto} /></div>
        <Button size="xl" variant="destructive" loading={busy} onClick={submit}><AlertOctagon /> {t("breakdown.send")}</Button>
      </Card>
    </div>
  );
}
