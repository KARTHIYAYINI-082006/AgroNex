import * as React from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { PlayCircle, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { byId, useAct, useSettings, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox, Field, Input, Select } from "@/components/ui/form";
import { Loading, PageHeader, QueryState, Table, Td } from "@/components/ui/misc";

type Travel = { id: number; from_village_id: number; to_village_id: number; minutes: number };

const NUMERIC = ["hours_per_acre_rotavator", "travel_speed_kmph", "acre_mismatch_pct", "diesel_flag_factor", "dues_reminder_days"];

type CronOut = { already_ran: boolean; run_date: string; summary: Record<string, number> | null };

export default function Settings() {
  const { t } = useTranslation();
  const s = useSettings();
  const villages = useVillages();
  const form = useForm<Record<string, unknown>>();
  React.useEffect(() => { if (s.data) form.reset(s.data); }, [s.data, form]);

  const save = useAct((v: Record<string, unknown>) => {
    const values: Record<string, unknown> = { ...v };
    for (const k of NUMERIC) values[k] = Number(values[k]);
    values.depot_village_id = values.depot_village_id ? Number(values.depot_village_id) : null;
    return api("/settings", { method: "PUT", body: { values } });
  }, { invalidate: [["settings"]] });

  const [cronOut, setCronOut] = React.useState<CronOut | null>(null);
  const cron = useAct(() => api<CronOut>("/cron/run-now", { method: "POST" }), {
    success: t("settings.cron_done"), onSuccess: setCronOut,
  });

  const travel = useQuery({ queryKey: ["travel"], queryFn: () => api<Travel[]>("/village-travel") });
  const tf = useForm<{ from_village_id: string; to_village_id: string; minutes: string }>();
  const addTravel = useAct((v: { from_village_id: string; to_village_id: string; minutes: string }) =>
    api("/village-travel", { body: { from_village_id: Number(v.from_village_id), to_village_id: Number(v.to_village_id), minutes: Number(v.minutes) } }),
  { invalidate: [["travel"]], onSuccess: () => tf.reset() });
  const delTravel = useAct((id: number) => api(`/village-travel/${id}`, { method: "DELETE" }), { invalidate: [["travel"]] });
  const vmap = byId(villages.data);

  if (s.isLoading) return <Loading />;
  const text = (k: string, type = "text") => (
    <Field label={t(`settings.${k}`)} key={k}><Input type={type} step="any" {...form.register(k)} /></Field>
  );

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("nav.settings")} actions={
        <Button variant="accent" loading={cron.isPending} onClick={() => cron.mutate(undefined)}><PlayCircle /> {t("settings.run_cron")}</Button>
      } />
      {cronOut && (
        <p className="-mt-3 text-xs text-muted-foreground">
          {cronOut.already_ran ? t("settings.cron_already") : t("settings.cron_result")}{" "}
          {Object.entries(cronOut.summary ?? {}).filter(([k]) => !k.startsWith("_")).map(([k, v]) => `${t(`settings.cron_${k}`)}: ${v}`).join(" · ")}
        </p>
      )}
      <Card>
        <CardHeader><CardTitle>{t("settings.business")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {text("business_name")}{text("business_phone", "tel")}{text("business_address")}{text("owner_email", "email")}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t("settings.operations")}</CardTitle></CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          <Field label={t("settings.depot_village_id")}>
            <Select {...form.register("depot_village_id")}>
              <option value="">{t("common.choose")}</option>
              {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
            </Select>
          </Field>
          {text("work_day_start", "time")}{text("work_day_end", "time")}
          {text("travel_speed_kmph", "number")}{text("hours_per_acre_rotavator", "number")}{text("acre_mismatch_pct", "number")}
          {text("diesel_flag_factor", "number")}{text("dues_reminder_days", "number")}
          <div className="flex items-end pb-2"><Checkbox label={t("settings.bill_stuck_time")} {...form.register("bill_stuck_time")} /></div>
        </CardContent>
      </Card>
      <div className="flex justify-end">
        <Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{t("common.save")}</Button>
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t("settings.travel_title")}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t("settings.travel_hint")}</p>
          </div>
        </CardHeader>
        <CardContent>
          <form className="mb-3 grid gap-2 sm:grid-cols-4" onSubmit={tf.handleSubmit((v) => addTravel.mutate(v))}>
            <Select {...tf.register("from_village_id", { required: true })}>
              <option value="">{t("common.from")}</option>
              {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
            </Select>
            <Select {...tf.register("to_village_id", { required: true })}>
              <option value="">{t("common.to")}</option>
              {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
            </Select>
            <Input type="number" min={1} placeholder={t("settings.minutes")} {...tf.register("minutes", { required: true })} />
            <Button type="submit" loading={addTravel.isPending}>{t("common.add")}</Button>
          </form>
          <QueryState q={travel} empty={(d) => d.length === 0}>
            {(rows) => (
              <Table head={[t("common.from"), t("common.to"), t("settings.minutes"), ""]}>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td>{nameOf(vmap[r.from_village_id])}</Td><Td>{nameOf(vmap[r.to_village_id])}</Td><Td>{r.minutes}</Td>
                    <Td className="text-right"><Button size="icon" variant="ghost" onClick={() => delTravel.mutate(r.id)} aria-label={t("common.delete")}><Trash2 /></Button></Td>
                  </tr>
                ))}
              </Table>
            )}
          </QueryState>
        </CardContent>
      </Card>
    </div>
  );
}
