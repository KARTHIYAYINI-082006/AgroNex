import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { Copy, ExternalLink, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, type Page } from "@/lib/api";
import type { Farmer } from "@/lib/types";
import { byId, useAct, useGroups, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtNum } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge, Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, SearchInput, Table, Td } from "@/components/ui/misc";

type FarmerForm = { name: string; phone: string; email: string; village_id: string; group_id: string; preferred_language: "hi" | "en"; notes: string; field_name: string; size_value: string; size_unit: "bigha" | "acre" };
type FieldForm = { name: string; size_value: string; size_unit: "bigha" | "acre"; village_id: string; survey_no: string };

export const statusUrl = (token: string) => `${location.origin}/s/${token}`;

export default function Farmers() {
  const { t } = useTranslation();
  const [q, setQ] = React.useState("");
  const [village, setVillage] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [creating, setCreating] = React.useState(false);
  const [openId, setOpenId] = React.useState<number | null>(null);
  const villages = useVillages();
  const groups = useGroups();
  const vmap = byId(villages.data);
  const gmap = byId(groups.data);

  const list = useQuery({
    queryKey: ["farmers", q, village, page],
    queryFn: () => api<Page<Farmer>>("/farmers", { query: { q, village_id: village, page, page_size: 25 } }),
  });

  const form = useForm<FarmerForm>({ defaultValues: { preferred_language: "hi", size_unit: "bigha" } });
  const create = useAct((v: FarmerForm) => api("/farmers", { body: {
    name: v.name, phone: v.phone || null, email: v.email || null, village_id: Number(v.village_id), group_id: v.group_id ? Number(v.group_id) : null,
    preferred_language: v.preferred_language, notes: v.notes || null,
    field: v.size_value ? { name: v.field_name || t("requests.default_field_name"), size_value: Number(v.size_value), size_unit: v.size_unit } : null,
  } }), { invalidate: [["farmers"]], onSuccess: () => { setCreating(false); form.reset(); } });

  return (
    <div>
      <PageHeader title={t("nav.farmers")} subtitle={t("farmers.subtitle")} actions={<Button onClick={() => setCreating(true)}><Plus /> {t("farmers.add")}</Button>} />
      <div className="mb-3 flex flex-wrap gap-2">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} className="w-full sm:w-72" placeholder={t("farmers.search")} />
        <Select className="w-full sm:w-56" value={village} onChange={(e) => { setVillage(e.target.value); setPage(1); }}>
          <option value="">{t("common.all")} · {t("common.village")}</option>
          {villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}
        </Select>
      </div>
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("common.name"), t("common.phone"), t("common.village"), t("farmers.group"), t("farmers.fields"), t("common.language")]}>
              {d.items.map((f) => (
                <tr key={f.id} className="cursor-pointer hover:bg-muted/40" onClick={() => setOpenId(f.id)}>
                  <Td className="font-medium">{f.name}</Td>
                  <Td>{f.phone ?? "—"}</Td>
                  <Td>{nameOf(vmap[f.village_id])}</Td>
                  <Td>{f.group_id ? <Badge tone="soil">{gmap[f.group_id]?.name}</Badge> : "—"}</Td>
                  <Td>{f.fields.length ? `${f.fields.length} · ${fmtNum(f.fields.reduce((s, x) => s + Number(x.area_acres), 0))} ${t("units.acres")}` : "—"}</Td>
                  <Td>{f.preferred_language === "hi" ? "हिंदी" : "English"}</Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>

      <Dialog open={creating} onOpenChange={setCreating} title={t("farmers.add")} className="max-w-2xl"
        footer={<Button loading={create.isPending} onClick={form.handleSubmit((v) => create.mutate(v))}>{t("common.save")}</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("common.name")} error={form.formState.errors.name && t("validation.required")}><Input {...form.register("name", { required: true })} /></Field>
          <Field label={t("common.phone")}><Input inputMode="tel" {...form.register("phone")} /></Field>
          <Field label={t("common.village")} error={form.formState.errors.village_id && t("validation.required")}>
            <Select {...form.register("village_id", { required: true })}><option value="">{t("common.choose")}</option>{villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}</Select>
          </Field>
          <Field label={t("farmers.group")}>
            <Select {...form.register("group_id")}><option value="">—</option>{groups.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
          </Field>
          <Field label={t("requests.sms_language")}><Select {...form.register("preferred_language")}><option value="hi">हिंदी</option><option value="en">English</option></Select></Field>
          <Field label={`${t("common.email")} (${t("common.optional")})`}><Input type="email" {...form.register("email")} /></Field>
          <p className="text-sm font-medium sm:col-span-2">{t("farmers.first_field")}</p>
          <Field label={t("requests.field_name")}><Input {...form.register("field_name")} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label={t("requests.size")}><Input type="number" step="any" {...form.register("size_value")} /></Field>
            <Field label={t("requests.unit")}><Select {...form.register("size_unit")}><option value="bigha">{t("units.bigha")}</option><option value="acre">{t("units.acre")}</option></Select></Field>
          </div>
        </div>
      </Dialog>
      {openId && <FarmerDetail id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function FarmerDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { t } = useTranslation();
  const villages = useVillages();
  const vmap = byId(villages.data);
  const q = useQuery({ queryKey: ["farmer", id], queryFn: () => api<Farmer>(`/farmers/${id}`) });
  const ff = useForm<FieldForm>({ defaultValues: { size_unit: "bigha" } });
  const add = useAct((v: FieldForm) => api(`/farmers/${id}/fields`, { body: { name: v.name, size_value: Number(v.size_value), size_unit: v.size_unit, village_id: v.village_id ? Number(v.village_id) : null, survey_no: v.survey_no || null } }), {
    invalidate: [["farmer", String(id)], ["farmer"], ["farmers"]], onSuccess: () => ff.reset({ size_unit: "bigha" }),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={q.data?.name ?? "…"} className="max-w-2xl">
      <QueryState q={q}>
        {(f) => (
          <div className="flex flex-col gap-4">
            <div className="grid gap-2 text-sm sm:grid-cols-2">
              <p><span className="text-muted-foreground">{t("common.phone")}:</span> {f.phone ?? "—"}</p>
              <p><span className="text-muted-foreground">{t("common.village")}:</span> {nameOf(vmap[f.village_id])}</p>
              <p><span className="text-muted-foreground">{t("requests.sms_language")}:</span> {f.preferred_language === "hi" ? "हिंदी" : "English"}</p>
            </div>
            <Card className="flex items-center gap-2 bg-primary-soft/50 p-3 text-sm">
              <span className="flex-1 truncate">{t("farmers.status_link")}: <span className="text-primary">{statusUrl(f.status_token)}</span></span>
              <Button size="icon" variant="ghost" onClick={() => { void navigator.clipboard.writeText(statusUrl(f.status_token)); toast.success(t("farmers.copied")); }}><Copy /></Button>
              <a href={statusUrl(f.status_token)} target="_blank" rel="noreferrer" className="p-2 text-primary"><ExternalLink className="size-4" /></a>
            </Card>
            <div>
              <p className="mb-2 font-medium">{t("farmers.fields")}</p>
              <Table head={[t("requests.field_name"), t("common.village"), t("farmers.saved_as"), t("units.acres"), t("farmers.survey_no")]}>
                {f.fields.map((x) => (
                  <tr key={x.id}>
                    <Td>{x.name}</Td><Td>{nameOf(vmap[x.village_id])}</Td>
                    <Td>{fmtNum(x.original_value)} {t(`units.${x.original_unit}`)}</Td>
                    <Td className="font-medium tabular-nums">{fmtNum(x.area_acres, 3)}</Td><Td>{x.survey_no ?? "—"}</Td>
                  </tr>
                ))}
              </Table>
            </div>
            <form className="grid gap-2 rounded-lg border border-dashed border-border p-3 sm:grid-cols-5" onSubmit={ff.handleSubmit((v) => add.mutate(v))}>
              <Input placeholder={t("requests.field_name")} {...ff.register("name", { required: true })} />
              <Input type="number" step="any" placeholder={t("requests.size")} {...ff.register("size_value", { required: true })} />
              <Select {...ff.register("size_unit")}><option value="bigha">{t("units.bigha")}</option><option value="acre">{t("units.acre")}</option></Select>
              <Select {...ff.register("village_id")}><option value="">{nameOf(vmap[f.village_id])}</option>{villages.data?.map((v) => <option key={v.id} value={v.id}>{nameOf(v)}</option>)}</Select>
              <Button type="submit" loading={add.isPending}><Plus /> {t("farmers.add_field")}</Button>
            </form>
          </div>
        )}
      </QueryState>
    </Dialog>
  );
}
