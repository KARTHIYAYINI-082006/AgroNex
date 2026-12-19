import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useFieldArray, useForm } from "react-hook-form";
import { AlertTriangle, CalendarClock, CheckCircle2, PackagePlus, Plus, Trash2, Wrench } from "lucide-react";
import { api, type Page } from "@/lib/api";
import type { Booking, Machine } from "@/lib/types";
import { byId, useAct, useMachines, useUsers } from "@/lib/queries";
import { fmtDateTime, fmtINR, fmtNum } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { QueryState, Table, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { ScheduleDialog } from "@/components/ScheduleDialog";

export type Breakdown = { id: number; machine_id: number; booking_id: number | null; reported_by: number | null; mechanic_id: number | null; description: string; photo_url: string | null; status: string; reported_at: string; acknowledged_at: string | null; fixed_at: string | null; affected: number };
export type Part = { id: number; name: string; part_no: string; machine_type: string; qty: number; min_qty: number; unit_cost: string; low: boolean };
type Rec = { id: number; machine_id: number; breakdown_id: number | null; kind: string; description: string; engine_hours_at: string; labour_cost: string; parts_cost: string; total_cost: string; performed_by: number | null; performed_at: string; parts: { name: string; qty: number; unit_cost: string }[] };

/** Breakdown alerts: acknowledge → fixing → log the fix. Staff also see affected bookings to reassign. */
export function BreakdownList({ staffView = false }: { staffView?: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [showFixed, setShowFixed] = React.useState(false);
  const [affectedOf, setAffectedOf] = React.useState<Breakdown | null>(null);
  const mmap = byId(useMachines().data);
  const umap = byId(useUsers().data);
  const q = useQuery({ queryKey: ["breakdowns", showFixed], queryFn: () => api<Breakdown[]>("/breakdowns", { query: { open_only: !showFixed } }), refetchInterval: 30_000 });
  const setStatus = useAct(({ id, status }: { id: number; status: string }) => api(`/breakdowns/${id}/status`, { body: { status } }), { invalidate: [["breakdowns"], ["counters"]] });
  return (
    <div>
      <div className="mb-3 flex justify-end"><Button size="sm" variant="ghost" onClick={() => setShowFixed((v) => !v)}>{showFixed ? t("mech.show_open") : t("mech.show_all")}</Button></div>
      <QueryState q={q} empty={(d) => d.length === 0} emptyHint={t("mech.no_breakdowns")}>
        {(rows) => (
          <div className="flex flex-col gap-3">
            {rows.map((b) => (
              <Card key={b.id} className={cn("p-4", b.status === "reported" && "border-destructive/50")}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-2 text-lg font-semibold">{b.status !== "fixed" && <AlertTriangle className="size-5 text-destructive" />}{mmap[b.machine_id]?.code} <span className="text-sm font-normal text-muted-foreground">{mmap[b.machine_id] && t(`machine_type.${mmap[b.machine_id].type}`)}</span></p>
                    <p className="text-xs text-muted-foreground">{fmtDateTime(b.reported_at)} · {b.reported_by ? umap[b.reported_by]?.name : ""}</p>
                  </div>
                  <StatusBadge status={b.status} />
                </div>
                <p className="mt-2 text-[15px]">{b.description}</p>
                {b.photo_url && <a href={b.photo_url} target="_blank" rel="noreferrer"><img src={b.photo_url} alt="" className="mt-2 max-h-40 rounded-lg object-cover" /></a>}
                {b.status !== "fixed" && b.affected > 0 && (
                  <button className="mt-2 text-sm font-medium text-warning underline cursor-pointer" onClick={() => setAffectedOf(b)}>{t("mech.affected", { n: b.affected })}</button>
                )}
                {b.status !== "fixed" && (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {b.status === "reported" && <Button size="lg" onClick={() => setStatus.mutate({ id: b.id, status: "acknowledged" })}><CheckCircle2 /> {t("mech.acknowledge")}</Button>}
                    {(b.status === "reported" || b.status === "acknowledged") && <Button size="lg" variant="accent" onClick={() => setStatus.mutate({ id: b.id, status: "fixing" })}><Wrench /> {t("mech.start_fixing")}</Button>}
                    <Button size="lg" variant="secondary" onClick={() => void nav({ to: staffView ? "/app/maintenance" : "/mech/log", search: { breakdown: b.id, machine: b.machine_id, tab: "log" } as never })}><CheckCircle2 /> {t("mech.log_fix")}</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      {affectedOf && <Affected b={affectedOf} onClose={() => setAffectedOf(null)} canAct={staffView} />}
    </div>
  );
}

function Affected({ b, onClose, canAct }: { b: Breakdown; onClose: () => void; canAct: boolean }) {
  const { t } = useTranslation();
  const [moving, setMoving] = React.useState<Booking | null>(null);
  const q = useQuery({ queryKey: ["affected", b.id], queryFn: () => api<Booking[]>(`/breakdowns/${b.id}/affected`) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("mech.affected_title")} description={t("mech.affected_hint")} className="max-w-2xl">
      <QueryState q={q} empty={(d) => d.length === 0}>
        {(rows) => (
          <ul className="divide-y divide-border text-sm">
            {rows.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{x.farmer_name}</span> · {fmtDateTime(x.scheduled_start)} <StatusBadge status={x.status} /></span>
                {canAct && <Button size="sm" onClick={() => setMoving(x)}><CalendarClock /> {t("mech.reassign")}</Button>}
              </li>
            ))}
          </ul>
        )}
      </QueryState>
      {moving && <ScheduleDialog booking={moving} onClose={() => { setMoving(null); void q.refetch(); }} />}
    </Dialog>
  );
}

export function ServiceDue() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["serviceDue"], queryFn: () => api<Machine[]>("/maintenance/service-due") });
  return (
    <QueryState q={q} empty={(d) => d.length === 0} emptyHint={t("mech.all_serviced")}>
      {(rows) => (
        <div className="flex flex-col gap-3">
          {rows.map((m) => {
            const over = Number(m.hours_since_service) - Number(m.service_interval_hours);
            return (
              <Card key={m.id} className="p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-lg font-semibold">{m.code} <span className="text-sm font-normal text-muted-foreground">{t(`machine_type.${m.type}`)}</span></p>
                    <p className="text-sm text-muted-foreground">{t("mech.engine_hours", { h: fmtNum(m.engine_hours, 1) })}</p>
                  </div>
                  <StatusBadge status={m.service_state} />
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
                  <div className={cn("h-full", m.service_state === "due" ? "bg-destructive" : "bg-warning")} style={{ width: `${Math.min(100, (Number(m.hours_since_service) / Number(m.service_interval_hours)) * 100)}%` }} />
                </div>
                <p className="mt-1 text-sm">{over >= 0 ? <span className="font-medium text-destructive">{t("mech.overdue_by", { h: fmtNum(over, 1) })}</span> : t("mech.due_in", { h: fmtNum(-over, 1) })} · {t("mech.interval", { h: fmtNum(m.service_interval_hours, 0) })}</p>
                <Button className="mt-3 w-full" variant="secondary" onClick={() => void nav({ to: location.pathname.startsWith("/app") ? "/app/maintenance" : "/mech/log", search: { machine: m.id, kind: "service", tab: "log" } as never })}><Wrench /> {t("mech.log_service")}</Button>
              </Card>
            );
          })}
        </div>
      )}
    </QueryState>
  );
}

type LogF = { machine_id: string; kind: "service" | "repair"; description: string; engine_hours_at: string; labour_cost: string; parts: { part_id: string; qty: string }[] };

export function LogWork() {
  const { t } = useTranslation();
  const search = useSearch({ strict: false }) as { breakdown?: number; machine?: number; kind?: string };
  const machines = useMachines();
  const parts = useQuery({ queryKey: ["parts"], queryFn: () => api<Part[]>("/spare-parts") });
  const form = useForm<LogF>({ defaultValues: { machine_id: search.machine ? String(search.machine) : "", kind: (search.kind as "service") ?? (search.breakdown ? "repair" : "service"), labour_cost: "0", parts: [] } });
  const arr = useFieldArray({ control: form.control, name: "parts" });
  const mid = Number(form.watch("machine_id"));
  const machine = machines.data?.find((m) => m.id === mid);
  React.useEffect(() => { if (machine && !form.getValues("engine_hours_at")) form.setValue("engine_hours_at", String(Number(machine.engine_hours))); }, [machine, form]);
  const pmap = byId(parts.data);
  const partsCost = form.watch("parts").reduce((s, p) => s + Number(pmap[Number(p.part_id)]?.unit_cost ?? 0) * Number(p.qty || 0), 0);
  const save = useAct((v: LogF) => api("/maintenance/records", { body: {
    machine_id: Number(v.machine_id), kind: v.kind, description: v.description, engine_hours_at: v.engine_hours_at ? Number(v.engine_hours_at) : null,
    labour_cost: Number(v.labour_cost || 0), parts: v.parts.filter((p) => p.part_id).map((p) => ({ part_id: Number(p.part_id), qty: Number(p.qty) })),
    breakdown_id: search.breakdown ?? null,
  } }), { invalidate: [["breakdowns"], ["serviceDue"], ["parts"], ["records"], ["machines"], ["counters"]], success: t("mech.logged"), onSuccess: () => form.reset({ machine_id: "", kind: "service", description: "", engine_hours_at: "", labour_cost: "0", parts: [] }) });
  return (
    <Card className="flex flex-col gap-4 p-4">
      {search.breakdown && <Badge tone="danger" className="w-fit">{t("mech.fixing_breakdown", { id: search.breakdown })}</Badge>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("bookings.machine")}><Select className="h-12" {...form.register("machine_id", { required: true })}><option value="">{t("common.choose")}</option>{machines.data?.map((m) => <option key={m.id} value={m.id}>{m.code} · {t(`machine_type.${m.type}`)}</option>)}</Select></Field>
        <Field label={t("mech.kind")}><Select className="h-12" {...form.register("kind")}><option value="service">{t("mech.kind_service")}</option><option value="repair">{t("mech.kind_repair")}</option></Select></Field>
        <Field label={t("mech.hours_at")}><Input type="number" step="0.1" className="h-12" {...form.register("engine_hours_at")} /></Field>
        <Field label={t("mech.labour")}><Input type="number" step="1" className="h-12" {...form.register("labour_cost")} /></Field>
      </div>
      <Field label={t("mech.work_done")}><Textarea rows={3} {...form.register("description", { required: true, minLength: 3 })} /></Field>
      <div>
        <p className="mb-2 text-sm font-medium">{t("mech.parts_used")}</p>
        {arr.fields.map((f, i) => (
          <div key={f.id} className="mb-2 flex gap-2">
            <Select className="flex-1" {...form.register(`parts.${i}.part_id`)}>
              <option value="">{t("common.choose")}</option>
              {parts.data?.filter((p) => !machine || p.machine_type === machine.type || p.machine_type === "tractor").map((p) => <option key={p.id} value={p.id} disabled={p.qty === 0}>{p.name} ({t("mech.in_stock", { n: p.qty })})</option>)}
            </Select>
            <Input type="number" min={1} className="w-20" {...form.register(`parts.${i}.qty`)} />
            <Button type="button" variant="ghost" size="icon" onClick={() => arr.remove(i)} aria-label={t("common.delete")}><Trash2 /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => arr.append({ part_id: "", qty: "1" })}><Plus /> {t("mech.add_part")}</Button>
      </div>
      <p className="text-sm">{t("mech.total_cost")}: <span className="font-semibold">{fmtINR(partsCost + Number(form.watch("labour_cost") || 0))}</span></p>
      <Button size="xl" loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}><CheckCircle2 /> {t("mech.save_work")}</Button>
    </Card>
  );
}

export function PartsStock() {
  const { t } = useTranslation();
  const [restocking, setRestocking] = React.useState<Part | null>(null);
  const [adding, setAdding] = React.useState(false);
  const q = useQuery({ queryKey: ["parts"], queryFn: () => api<Part[]>("/spare-parts") });
  const cl = useQuery({ queryKey: ["checklist"], queryFn: () => api<{ next_season: string; parts: (Part & { shortfall: number; cost_to_restock: string })[]; machines: Machine[] }>("/maintenance/checklist") });
  const rf = useForm<{ qty: string; unit_cost: string }>();
  const restock = useAct((v: { qty: string; unit_cost: string }) => api(`/spare-parts/${restocking!.id}/restock`, { body: { qty: Number(v.qty), unit_cost: v.unit_cost ? Number(v.unit_cost) : null } }), {
    invalidate: [["parts"], ["checklist"]], onSuccess: () => { setRestocking(null); rf.reset(); },
  });
  const af = useForm<{ name: string; part_no: string; machine_type: string; qty: string; min_qty: string; unit_cost: string }>({ defaultValues: { machine_type: "tractor" } });
  const add = useAct((v: { name: string; part_no: string; machine_type: string; qty: string; min_qty: string; unit_cost: string }) => api("/spare-parts", { body: { ...v, qty: Number(v.qty), min_qty: Number(v.min_qty), unit_cost: Number(v.unit_cost) } }), {
    invalidate: [["parts"], ["checklist"]], onSuccess: () => { setAdding(false); af.reset(); },
  });
  return (
    <div className="flex flex-col gap-4">
      <QueryState q={cl}>
        {(c) => (
          <Card className={cn(c.parts.length ? "border-warning/50" : "border-success/40")}>
            <CardHeader><CardTitle>{t("mech.checklist_title", { season: t(`season.${c.next_season}`) })}</CardTitle></CardHeader>
            <CardContent className="text-sm">
              {c.parts.length === 0 ? <p className="text-success">{t("mech.checklist_ok")}</p> : (
                <ul className="list-disc space-y-1 pl-5">
                  {c.parts.map((p) => <li key={p.id}><span className="font-medium">{p.name}</span> — {t("mech.need_more", { n: p.shortfall })} ({fmtINR(p.cost_to_restock)})</li>)}
                </ul>
              )}
              {c.machines.length > 0 && <p className="mt-2 text-warning">{t("mech.machines_due", { list: c.machines.map((m) => m.code).join(", ") })}</p>}
            </CardContent>
          </Card>
        )}
      </QueryState>
      <div className="flex justify-end"><Button variant="outline" onClick={() => setAdding(true)}><Plus /> {t("mech.new_part")}</Button></div>
      <QueryState q={q} empty={(d) => d.length === 0}>
        {(rows) => (
          <Table head={[t("common.name"), t("masters.type"), t("mech.stock"), t("mech.min"), t("mech.unit_cost"), ""]}>
            {rows.map((p) => (
              <tr key={p.id} className={cn(p.low && "bg-warning-soft/60")}>
                <Td><p className="font-medium">{p.name}</p><p className="text-xs text-muted-foreground">{p.part_no}</p></Td>
                <Td>{p.machine_type === "tool" ? t("nav.tools") : t(`machine_type.${p.machine_type}`)}</Td>
                <Td className="tabular-nums">{p.qty} {p.low && <Badge tone="warning">{t("mech.low")}</Badge>}</Td>
                <Td className="tabular-nums">{p.min_qty}</Td>
                <Td>{fmtINR(p.unit_cost)}</Td>
                <Td className="text-right"><Button size="sm" variant="secondary" onClick={() => setRestocking(p)}><PackagePlus /> {t("mech.restock")}</Button></Td>
              </tr>
            ))}
          </Table>
        )}
      </QueryState>
      <Dialog open={!!restocking} onOpenChange={(o) => !o && setRestocking(null)} title={`${t("mech.restock")} · ${restocking?.name ?? ""}`}
        footer={<Button loading={restock.isPending} onClick={rf.handleSubmit((v) => restock.mutate(v))}>{t("common.save")}</Button>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("mech.qty_added")}><Input type="number" min={1} {...rf.register("qty", { required: true })} /></Field>
          <Field label={t("mech.unit_cost")}><Input type="number" min={0} placeholder={restocking?.unit_cost} {...rf.register("unit_cost")} /></Field>
        </div>
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding} title={t("mech.new_part")} footer={<Button loading={add.isPending} onClick={af.handleSubmit((v) => add.mutate(v))}>{t("common.save")}</Button>}>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("common.name")} className="col-span-2"><Input {...af.register("name", { required: true })} /></Field>
          <Field label={t("mech.part_no")}><Input {...af.register("part_no", { required: true })} /></Field>
          <Field label={t("masters.type")}><Select {...af.register("machine_type")}>{["tractor", "seed_drill", "harvester", "straw_reaper"].map((x) => <option key={x} value={x}>{t(`machine_type.${x}`)}</option>)}<option value="tool">{t("nav.tools")}</option></Select></Field>
          <Field label={t("mech.stock")}><Input type="number" min={0} {...af.register("qty", { required: true })} /></Field>
          <Field label={t("mech.min")}><Input type="number" min={0} {...af.register("min_qty", { required: true })} /></Field>
          <Field label={t("mech.unit_cost")}><Input type="number" min={0} {...af.register("unit_cost", { required: true })} /></Field>
        </div>
      </Dialog>
    </div>
  );
}

export function Records() {
  const { t } = useTranslation();
  const mmap = byId(useMachines().data);
  const q = useQuery({ queryKey: ["records"], queryFn: () => api<Page<Rec>>("/maintenance/records", { query: { page_size: 50 } }) });
  return (
    <QueryState q={q} empty={(d) => d.items.length === 0}>
      {(d) => (
        <Table head={[t("common.date"), t("bookings.machine"), t("mech.kind"), t("mech.work_done"), t("mech.parts_used"), t("mech.total_cost")]}>
          {d.items.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap">{fmtDateTime(r.performed_at)}<p className="text-xs text-muted-foreground">{fmtNum(r.engine_hours_at, 1)} {t("units.hours")}</p></Td>
              <Td className="font-medium">{mmap[r.machine_id]?.code}</Td>
              <Td><Badge tone={r.kind === "service" ? "info" : "warning"}>{t(`mech.kind_${r.kind}`)}</Badge></Td>
              <Td className="max-w-xs">{r.description}</Td>
              <Td className="text-xs">{r.parts.map((p) => `${p.name} ×${p.qty}`).join(", ") || "—"}</Td>
              <Td className="tabular-nums">{fmtINR(r.total_cost)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </QueryState>
  );
}


