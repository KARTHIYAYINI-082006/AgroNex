import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { useForm } from "react-hook-form";
import { ArrowUpToLine, CalendarPlus, Plus, Users, Wand2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { BookingRequest, Farmer } from "@/lib/types";
import { byId, useAct, useGroups, useServices, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtNum, todayIST } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form";
import { Empty, PageHeader, QueryState, Table, Tabs, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { ScheduleDialog } from "@/components/ScheduleDialog";

type GroupBooking = {
  id: number; group_id: number; group_name: string; service_id: number; preferred_date: string | null; discount_pct: string; notes: string | null; created_at: string;
  members: { farmer_id: number; farmer_name: string; field_id: number; field_name: string; acres: string; request_id: number | null; request_status: string | null; booking_id: number | null; booking_start: string | null }[];
};

export default function Queue() {
  const { t } = useTranslation();
  const search = useSearch({ strict: false }) as { request?: number };
  const [tab, setTab] = React.useState("queue");
  const [service, setService] = React.useState("");
  const [scheduling, setScheduling] = React.useState<BookingRequest | null>(null);
  const [moving, setMoving] = React.useState<BookingRequest | null>(null);
  const { user } = useAuth();
  const services = useServices();
  const smap = byId(services.data);
  const vmap = byId(useVillages().data);
  const q = useQuery({ queryKey: ["queue", service], queryFn: () => api<{ items: BookingRequest[] }>("/queue", { query: { service_id: service } }) });

  React.useEffect(() => {
    if (search.request && q.data) {
      const r = q.data.items.find((x) => x.id === Number(search.request));
      if (r) setScheduling(r);
    }
  }, [search.request, q.data]);

  const grouped = React.useMemo(() => {
    const m: Record<number, BookingRequest[]> = {};
    for (const r of q.data?.items ?? []) (m[r.service_id ?? 0] ??= []).push(r);
    return m;
  }, [q.data]);

  return (
    <div>
      <PageHeader title={t("nav.queue")} subtitle={t("queue.subtitle")} />
      <Tabs value={tab} onValueChange={setTab} tabs={[{ value: "queue", label: t("queue.tab_queue") }, { value: "groups", label: t("queue.tab_groups") }]} />
      {tab === "queue" ? (
        <>
          <Select className="mb-4 w-full sm:w-64" value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">{t("common.all")} · {t("requests.service")}</option>
            {services.data?.filter((s) => s.unit !== "day").map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}
          </Select>
          <QueryState q={q} empty={(d) => d.items.length === 0} emptyHint={t("queue.empty_hint")}>
            {() => (
              <div className="flex flex-col gap-5">
                {Object.entries(grouped).map(([sid, rows]) => (
                  <Card key={sid}>
                    <CardHeader><CardTitle>{nameOf(smap[Number(sid)])} <Badge tone="primary" className="ml-2">{rows.length}</Badge></CardTitle></CardHeader>
                    <CardContent>
                      <Table head={[t("queue.position"), t("requests.farmer"), t("common.village"), t("requests.area"), t("requests.wanted_date"), t("requests.received"), ""]}>
                        {rows.map((r) => (
                          <tr key={r.id} className={r.queue_position === 1 ? "bg-primary-soft/40" : ""}>
                            <Td><span className="grid size-8 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">{r.queue_position}</span></Td>
                            <Td>
                              <p className="font-medium">{r.farmer_name}</p>
                              <p className="text-xs text-muted-foreground">{r.phone}</p>
                              {r.group_booking_id && <Badge tone="soil" className="mt-1"><Users className="size-3" /> {t("source.group")}</Badge>}
                              {r.queue_override_reason && <Badge tone="warning" className="mt-1" title={r.queue_override_reason}>{t("queue.override")}: {r.queue_override_reason}</Badge>}
                            </Td>
                            <Td>{r.village_id ? nameOf(vmap[r.village_id]) : "—"}</Td>
                            <Td className="tabular-nums">{fmtNum(r.field_acres)} {t("units.acres")}</Td>
                            <Td>{fmtDate(r.preferred_date)}</Td>
                            <Td className="text-xs">{fmtDateTime(r.received_at)}</Td>
                            <Td className="whitespace-nowrap text-right">
                              {user?.role === "owner" && (r.queue_position ?? 1) > 1 && (
                                <Button size="sm" variant="ghost" onClick={() => setMoving(r)}><ArrowUpToLine /> {t("queue.move_up")}</Button>
                              )}
                              <Button size="sm" onClick={() => setScheduling(r)}><CalendarPlus /> {t("queue.schedule")}</Button>
                            </Td>
                          </tr>
                        ))}
                      </Table>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </QueryState>
        </>
      ) : <GroupBookings />}
      {scheduling && <ScheduleDialog request={scheduling} onClose={() => setScheduling(null)} />}
      {moving && <MoveUp req={moving} rows={grouped[moving.service_id ?? 0] ?? []} onClose={() => setMoving(null)} />}
    </div>
  );
}

function MoveUp({ req, rows, onClose }: { req: BookingRequest; rows: BookingRequest[]; onClose: () => void }) {
  const { t } = useTranslation();
  const form = useForm<{ before: string; reason: string }>({ defaultValues: { before: String(rows[0]?.id ?? "") } });
  const move = useAct((v: { before: string; reason: string }) => api(`/queue/${req.id}/move`, { body: { before_request_id: Number(v.before), reason: v.reason } }), {
    invalidate: [["queue"], ["requests"]], onSuccess: onClose,
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("queue.move_up")} description={t("queue.move_hint")}
      footer={<Button loading={move.isPending} onClick={form.handleSubmit((v) => move.mutate(v))}>{t("common.confirm")}</Button>}>
      <div className="grid gap-3">
        <Field label={t("queue.place_before")}>
          <Select {...form.register("before")}>{rows.filter((r) => r.id !== req.id && (r.queue_position ?? 0) < (req.queue_position ?? 0)).map((r) => <option key={r.id} value={r.id}>#{r.queue_position} · {r.farmer_name}</option>)}</Select>
        </Field>
        <Field label={t("common.reason")} error={form.formState.errors.reason && t("validation.min_reason")}><Textarea {...form.register("reason", { required: true, minLength: 3 })} /></Field>
      </div>
    </Dialog>
  );
}

function GroupBookings() {
  const { t } = useTranslation();
  const [creating, setCreating] = React.useState(false);
  const q = useQuery({ queryKey: ["groupBookings"], queryFn: () => api<GroupBooking[]>("/group-bookings") });
  const smap = byId(useServices().data);
  const scheduleAll = useAct((id: number) => api(`/group-bookings/${id}/schedule-all`, { method: "POST" }), {
    invalidate: [["groupBookings"], ["queue"], ["bookings"], ["board"], ["requests"]], success: t("queue.group_scheduled"),
  });
  return (
    <div>
      <div className="mb-3 flex justify-end"><Button onClick={() => setCreating(true)}><Plus /> {t("queue.new_group")}</Button></div>
      <QueryState q={q} empty={(d) => d.length === 0}>
        {(rows) => (
          <div className="grid gap-4 lg:grid-cols-2">
            {rows.map((g) => (
              <Card key={g.id}>
                <CardHeader>
                  <div>
                    <CardTitle>{g.group_name}</CardTitle>
                    <p className="mt-1 text-sm text-muted-foreground">{nameOf(smap[g.service_id])} · {fmtDate(g.preferred_date)} · <Badge tone="success">{t("queue.group_rate", { d: fmtNum(g.discount_pct) })}</Badge></p>
                  </div>
                  {g.members.some((m) => m.request_status === "new") && (
                    <Button size="sm" loading={scheduleAll.isPending} onClick={() => scheduleAll.mutate(g.id)}><Wand2 /> {t("queue.schedule_all")}</Button>
                  )}
                </CardHeader>
                <CardContent>
                  <ul className="divide-y divide-border text-sm">
                    {g.members.map((m) => (
                      <li key={m.request_id ?? m.field_id} className="flex items-center justify-between gap-2 py-2">
                        <span><span className="font-medium">{m.farmer_name}</span> · {m.field_name} · {fmtNum(m.acres)} {t("units.acres")}</span>
                        <span className="text-right text-xs">{m.booking_start ? fmtDateTime(m.booking_start) : m.request_status && <StatusBadge status={m.request_status} />}</span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </QueryState>
      {creating && <NewGroupBooking onClose={() => setCreating(false)} />}
    </div>
  );
}

function NewGroupBooking({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const groups = useGroups();
  const services = useServices();
  const form = useForm<{ group_id: string; service_id: string; preferred_date: string; crop: string; notes: string }>({ defaultValues: { preferred_date: todayIST(2), crop: "soybean" } });
  const gid = form.watch("group_id");
  const members = useQuery({
    queryKey: ["groupFarmers", gid],
    queryFn: () => api<{ items: Farmer[] }>("/farmers", { query: { group_id: gid, page_size: 200 } }),
    enabled: !!gid,
  });
  const [picked, setPicked] = React.useState<Record<number, boolean>>({});
  React.useEffect(() => {
    const all: Record<number, boolean> = {};
    for (const f of members.data?.items ?? []) for (const fl of f.fields) all[fl.id] = true;
    setPicked(all);
  }, [members.data]);
  const create = useAct((v: { group_id: string; service_id: string; preferred_date: string; crop: string; notes: string }) => {
    const list = (members.data?.items ?? []).flatMap((f) => f.fields.filter((fl) => picked[fl.id]).map((fl) => ({ farmer_id: f.id, field_id: fl.id })));
    return api("/group-bookings", { body: { group_id: Number(v.group_id), service_id: Number(v.service_id), preferred_date: v.preferred_date || null, crop: v.crop, notes: v.notes || null, members: list } });
  }, { invalidate: [["groupBookings"], ["queue"], ["requests"], ["counters"]], onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("queue.new_group")} description={t("queue.group_hint")} className="max-w-2xl"
      footer={<Button loading={create.isPending} onClick={form.handleSubmit((v) => create.mutate(v))}>{t("common.save")}</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("farmers.group")}><Select {...form.register("group_id", { required: true })}><option value="">{t("common.choose")}</option>{groups.data?.map((g) => <option key={g.id} value={g.id}>{g.name} ({fmtNum(g.discount_pct)}%)</option>)}</Select></Field>
        <Field label={t("requests.service")}><Select {...form.register("service_id", { required: true })}><option value="">{t("common.choose")}</option>{services.data?.filter((s) => s.unit !== "day").map((s) => <option key={s.id} value={s.id}>{nameOf(s)}</option>)}</Select></Field>
        <Field label={t("requests.wanted_date")}><Input type="date" {...form.register("preferred_date")} /></Field>
        <Field label={t("requests.crop")}><Select {...form.register("crop")}>{["soybean", "wheat", "other"].map((c) => <option key={c} value={c}>{t(`crop.${c}`)}</option>)}</Select></Field>
        <div className="max-h-64 overflow-y-auto rounded-lg border border-border p-3 sm:col-span-2">
          {!gid ? <p className="text-sm text-muted-foreground">{t("queue.pick_group")}</p>
            : members.data?.items.length === 0 ? <Empty /> : members.data?.items.flatMap((f) => f.fields.map((fl) => (
              <div key={fl.id} className="py-1">
                <Checkbox checked={!!picked[fl.id]} onChange={(e) => setPicked((p) => ({ ...p, [fl.id]: e.target.checked }))}
                  label={<span><span className="font-medium">{f.name}</span> · {fl.name} · {fmtNum(fl.area_acres)} {t("units.acres")}</span>} />
              </div>
            )))}
        </div>
      </div>
    </Dialog>
  );
}
