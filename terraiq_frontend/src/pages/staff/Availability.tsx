import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { byId, useAct, useUsers } from "@/lib/queries";
import { fmtDateTime, localInputToISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form";
import { PageHeader, QueryState, Table, Td } from "@/components/ui/misc";

type Row = { id: number; operator_id: number; from_ts: string; to_ts: string; reason: string };
type F = { operator_id: string; from_ts: string; to_ts: string; reason: string };

/** Operator leave (e.g. gone home to sow their own field). Unavailable operators cannot be assigned. */
export default function Availability() {
  const { t } = useTranslation();
  const ops = useUsers("operator");
  const omap = byId(ops.data);
  const q = useQuery({ queryKey: ["unavailability"], queryFn: () => api<Row[]>("/operator-unavailability") });
  const form = useForm<F>();
  const add = useAct((v: F) => api("/operator-unavailability", { body: { operator_id: Number(v.operator_id), from_ts: localInputToISO(v.from_ts), to_ts: localInputToISO(v.to_ts), reason: v.reason } }), {
    invalidate: [["unavailability"], ["board"]], onSuccess: () => form.reset(),
  });
  const del = useAct((id: number) => api(`/operator-unavailability/${id}`, { method: "DELETE" }), { invalidate: [["unavailability"], ["board"]] });
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title={t("nav.availability")} subtitle={t("leave.subtitle")} />
      <Card>
        <CardHeader><CardTitle>{t("leave.add")}</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-3 sm:grid-cols-5" onSubmit={form.handleSubmit((v) => add.mutate(v))}>
            <Field label={t("roles.operator")}><Select {...form.register("operator_id", { required: true })}><option value="">{t("common.choose")}</option>{ops.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
            <Field label={t("common.from")}><Input type="datetime-local" {...form.register("from_ts", { required: true })} /></Field>
            <Field label={t("common.to")}><Input type="datetime-local" {...form.register("to_ts", { required: true })} /></Field>
            <Field label={t("common.reason")}><Input placeholder={t("leave.reason_ph")} {...form.register("reason", { required: true, minLength: 2 })} /></Field>
            <div className="flex items-end"><Button type="submit" className="w-full" loading={add.isPending}>{t("common.add")}</Button></div>
          </form>
        </CardContent>
      </Card>
      <QueryState q={q} empty={(d) => d.length === 0}>
        {(rows) => (
          <Table head={[t("roles.operator"), t("common.from"), t("common.to"), t("common.reason"), ""]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td className="font-medium">{omap[r.operator_id]?.name}</Td><Td>{fmtDateTime(r.from_ts)}</Td><Td>{fmtDateTime(r.to_ts)}</Td><Td>{r.reason}</Td>
                <Td className="text-right"><Button size="icon" variant="ghost" onClick={() => del.mutate(r.id)} aria-label={t("common.delete")}><Trash2 /></Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
    </div>
  );
}
