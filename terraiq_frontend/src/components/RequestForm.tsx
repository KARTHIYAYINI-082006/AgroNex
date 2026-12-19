import * as React from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { CheckCircle2, UserRoundSearch } from "lucide-react";
import { api } from "@/lib/api";
import type { BookingRequest, Farmer } from "@/lib/types";
import { byId, useAct, useServices, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtNum, todayIST } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Badge } from "@/components/ui/card";

export type RequestPrefill = Partial<{
  phone: string; caller_name: string; village_id: number | null; service_id: number | null; crop: string | null;
  preferred_date: string | null; preferred_language: "hi" | "en"; size_value: number | null; size_unit: "acre" | "bigha" | null;
  notes: string | null; audio_url: string | null; transcript: string | null; source: string; farmer?: Farmer | null;
}>;

type F = {
  phone: string; caller_name: string; village_id: string; preferred_language: "hi" | "en"; field_choice: string;
  field_name: string; size_value: string; size_unit: "acre" | "bigha"; service_id: string; crop: string;
  preferred_date: string; time_window: string; source: string; notes: string;
};

export const SOURCES = ["call", "missed_call", "voice_note", "walk_in", "group", "auto_suggestion"];

/** Create a booking request, or complete one (callback → new). Returning farmers are looked up by phone. */
export function RequestForm({ prefill, existing, onDone }: { prefill?: RequestPrefill; existing?: BookingRequest; onDone: () => void }) {
  const { t } = useTranslation();
  const villages = useVillages();
  const services = useServices();
  const vmap = byId(villages.data);
  const [farmer, setFarmer] = React.useState<Farmer | null>(prefill?.farmer ?? null);
  const [looked, setLooked] = React.useState(false);

  const form = useForm<F>({
    defaultValues: {
      phone: existing?.phone ?? prefill?.phone ?? "",
      caller_name: existing?.caller_name ?? prefill?.caller_name ?? "",
      village_id: String(existing?.village_id ?? prefill?.village_id ?? ""),
      preferred_language: prefill?.preferred_language ?? "hi",
      field_choice: existing?.field_id ? String(existing.field_id) : "new",
      field_name: "", size_value: prefill?.size_value ? String(prefill.size_value) : "", size_unit: prefill?.size_unit ?? "bigha",
      service_id: String(existing?.service_id ?? prefill?.service_id ?? ""),
      crop: existing?.crop ?? prefill?.crop ?? "soybean",
      preferred_date: existing?.preferred_date ?? prefill?.preferred_date ?? todayIST(1),
      time_window: existing?.time_window ?? "any",
      source: existing?.source ?? prefill?.source ?? "call",
      notes: existing?.notes ?? prefill?.notes ?? "",
    },
  });
  const w = form.watch();

  const lookup = React.useCallback(async (phone: string) => {
    const digits = phone.replace(/\D/g, "").slice(-10);
    if (digits.length !== 10) return;
    const f = await api<Farmer | null>("/farmers/lookup", { query: { phone: digits } }).catch(() => null);
    setLooked(true);
    setFarmer(f);
    if (f) {
      form.setValue("caller_name", f.name);
      form.setValue("village_id", String(f.village_id));
      form.setValue("preferred_language", f.preferred_language);
      if (f.fields.length && !prefill?.size_value) form.setValue("field_choice", String(f.fields[0].id));
    }
  }, [form, prefill?.size_value]);

  React.useEffect(() => {
    const p = existing?.phone ?? prefill?.phone;
    if (p && !prefill?.farmer) void lookup(p);
  }, [existing?.phone, prefill?.phone, prefill?.farmer, lookup]);

  const village = vmap[Number(w.village_id)];
  const acresPreview = w.size_value && Number(w.size_value) > 0
    ? (w.size_unit === "acre" ? Number(w.size_value) : Number(w.size_value) * Number(village?.bigha_to_acre ?? 0))
    : null;

  const save = useAct((v: F) => {
    const newField = v.field_choice === "new" && v.size_value
      ? { name: v.field_name || t("requests.default_field_name"), village_id: Number(v.village_id) || null, size_value: Number(v.size_value), size_unit: v.size_unit }
      : null;
    const common = {
      farmer_id: farmer?.id ?? null, caller_name: v.caller_name || null, village_id: Number(v.village_id) || null,
      preferred_language: v.preferred_language, field_id: v.field_choice !== "new" ? Number(v.field_choice) : null,
      new_field: newField, service_id: Number(v.service_id) || null, crop: v.crop || null,
      preferred_date: v.preferred_date || null, time_window: v.time_window, notes: v.notes || null,
    };
    if (existing) return api(`/requests/${existing.id}`, { method: "PATCH", body: common });
    return api("/requests", { body: { ...common, phone: v.phone, source: v.source, audio_url: prefill?.audio_url ?? null, transcript: prefill?.transcript ?? null } });
  }, { invalidate: [["requests"], ["counters"], ["queue"]], success: t("requests.saved"), onSuccess: onDone });

  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={form.handleSubmit((v) => save.mutate(v))}>
      <Field label={t("common.phone")} className="sm:col-span-2"
        hint={looked ? (farmer ? <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 className="size-3.5" />{t("requests.returning_farmer", { name: farmer.name })}</span> : t("requests.new_farmer")) : t("requests.phone_hint")}>
        <div className="flex gap-2">
          <Input inputMode="tel" disabled={!!existing} {...form.register("phone", { required: true, pattern: /^[\d\s+]{10,14}$/ })}
            onBlur={(e) => void lookup(e.target.value)} />
          <Button type="button" variant="outline" onClick={() => void lookup(form.getValues("phone"))} aria-label={t("requests.lookup")}><UserRoundSearch /></Button>
        </div>
      </Field>
      <Field label={t("requests.farmer_name")} error={form.formState.errors.caller_name && t("validation.required")}>
        <Input disabled={!!farmer} {...form.register("caller_name")} />
      </Field>
      <Field label={t("common.village")}>
        <Select disabled={!!farmer} {...form.register("village_id")}>
          <option value="">{t("common.choose")}</option>
          {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
        </Select>
      </Field>
      {!farmer && (
        <Field label={t("requests.sms_language")}>
          <Select {...form.register("preferred_language")}><option value="hi">हिंदी</option><option value="en">English</option></Select>
        </Field>
      )}
      <Field label={t("requests.field")} className={farmer ? "sm:col-span-2" : ""}>
        <Select {...form.register("field_choice")}>
          {farmer?.fields.map((f) => (
            <option key={f.id} value={f.id}>{f.name} · {fmtNum(f.area_acres)} {t("units.acres")} ({fmtNum(f.original_value)} {t(`units.${f.original_unit}`)})</option>
          ))}
          <option value="new">+ {t("requests.new_field")}</option>
        </Select>
      </Field>
      {w.field_choice === "new" && (
        <div className="grid gap-3 rounded-lg border border-dashed border-border bg-muted/30 p-3 sm:col-span-2 sm:grid-cols-3">
          <Field label={t("requests.field_name")}><Input placeholder={t("requests.default_field_name")} {...form.register("field_name")} /></Field>
          <Field label={t("requests.size")}><Input type="number" step="any" min="0" {...form.register("size_value")} /></Field>
          <Field label={t("requests.unit")}>
            <Select {...form.register("size_unit")}><option value="bigha">{t("units.bigha")}</option><option value="acre">{t("units.acre")}</option></Select>
          </Field>
          <p className="text-sm sm:col-span-3">
            {acresPreview !== null && village
              ? <Badge tone="primary">= {fmtNum(acresPreview, 3)} {t("units.acres")} · {t("requests.bigha_rule", { v: nameOf(village), r: fmtNum(village.bigha_to_acre, 4) })}</Badge>
              : <span className="text-muted-foreground">{t("requests.choose_village_for_bigha")}</span>}
          </p>
        </div>
      )}
      <Field label={t("requests.service")}>
        <Select {...form.register("service_id")}>
          <option value="">{t("common.choose")}</option>
          {services.data?.filter((s) => s.active && s.unit !== "day").map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
        </Select>
      </Field>
      <Field label={t("requests.crop")}>
        <Select {...form.register("crop")}>{["soybean", "wheat", "other"].map((c) => <option key={c} value={c}>{t(`crop.${c}`)}</option>)}</Select>
      </Field>
      <Field label={t("requests.wanted_date")}><Input type="date" {...form.register("preferred_date")} /></Field>
      <Field label={t("requests.window")}>
        <Select {...form.register("time_window")}>{["any", "morning", "afternoon"].map((x) => <option key={x} value={x}>{t(`window.${x}`)}</option>)}</Select>
      </Field>
      {!existing && (
        <Field label={t("requests.source")}>
          <Select {...form.register("source")}>{SOURCES.filter((s) => s !== "auto_suggestion").map((s) => <option key={s} value={s}>{t(`source.${s}`)}</option>)}</Select>
        </Field>
      )}
      <Field label={t("common.notes")} className="sm:col-span-2"><Textarea rows={2} {...form.register("notes")} /></Field>
      {prefill?.transcript && (
        <div className="rounded-lg bg-accent-soft p-3 text-sm sm:col-span-2">
          <p className="mb-1 text-xs font-semibold text-soil">{t("requests.transcript")}</p>
          <p className="whitespace-pre-wrap">{prefill.transcript}</p>
        </div>
      )}
      <div className="flex justify-end gap-2 sm:col-span-2">
        <Button type="button" variant="outline" onClick={onDone}>{t("common.cancel")}</Button>
        <Button type="submit" loading={save.isPending}>{existing ? t("requests.complete") : t("requests.create")}</Button>
      </div>
    </form>
  );
}
