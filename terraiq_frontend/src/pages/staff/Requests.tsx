import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { CalendarPlus, Mic, PhoneMissed, Plus, X, Volume2, Pencil } from "lucide-react";
import { useForm } from "react-hook-form";
import { api, type Page } from "@/lib/api";
import type { BookingRequest } from "@/lib/types";
import { byId, useAct, useServices, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtDate, fmtDateTime, fmtNum } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, SearchInput, Table, Tabs, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { RequestForm, type RequestPrefill } from "@/components/RequestForm";
import { VoiceNote } from "@/components/VoiceNote";

const TABS = ["open", "callback_pending", "new", "scheduled", "closed"];

export default function Requests() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [tab, setTab] = React.useState("open");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [dialog, setDialog] = React.useState<null | "new" | "voice" | "missed">(null);
  const [prefill, setPrefill] = React.useState<RequestPrefill | undefined>();
  const [editing, setEditing] = React.useState<BookingRequest | null>(null);
  const [closing, setClosing] = React.useState<BookingRequest | null>(null);
  const services = byId(useServices().data);
  const villages = byId(useVillages().data);

  const list = useQuery({
    queryKey: ["requests", tab, q, page],
    queryFn: () => api<Page<BookingRequest>>("/requests", { query: { status: tab, q, page, page_size: 25 } }),
  });

  const missed = useForm<{ phone: string; caller_name: string }>();
  const addMissed = useAct((v: { phone: string; caller_name: string }) => api("/requests/missed-call", { body: { phone: v.phone, caller_name: v.caller_name || null } }), {
    invalidate: [["requests"], ["counters"]], success: t("requests.missed_saved"), onSuccess: () => { setDialog(null); missed.reset(); },
  });
  const closeForm = useForm<{ reason: string }>();
  const doClose = useAct((v: { reason: string }) => api(`/requests/${closing!.id}/close`, { body: v }), {
    invalidate: [["requests"], ["counters"], ["queue"]], onSuccess: () => { setClosing(null); closeForm.reset(); },
  });

  return (
    <div>
      <PageHeader title={t("nav.requests")} subtitle={t("requests.subtitle")} actions={<>
        <Button variant="outline" onClick={() => setDialog("missed")}><PhoneMissed /> {t("requests.log_missed")}</Button>
        <Button variant="outline" onClick={() => setDialog("voice")}><Mic /> {t("requests.voice_note")}</Button>
        <Button onClick={() => { setPrefill(undefined); setDialog("new"); }}><Plus /> {t("requests.new")}</Button>
      </>} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Tabs value={tab} onValueChange={(v) => { setTab(v); setPage(1); }} tabs={TABS.map((x) => ({ value: x, label: t(`requests.tab_${x}`) }))} />
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} className="mb-4 w-full sm:w-64" placeholder={t("requests.search")} />
      </div>
      <QueryState q={list} empty={(d) => d.items.length === 0} emptyHint={t("requests.empty_hint")}>
        {(d) => (
          <>
            <Table head={[t("requests.received"), t("requests.farmer"), t("common.village"), t("requests.service"), t("requests.area"), t("requests.wanted_date"), t("requests.source"), t("queue.position"), t("common.status"), ""]}>
              {d.items.map((r) => (
                <tr key={r.id} className="hover:bg-muted/40">
                  <Td className="whitespace-nowrap text-xs">{fmtDateTime(r.received_at)}</Td>
                  <Td><p className="font-medium">{r.farmer_name ?? "—"}</p><p className="text-xs text-muted-foreground">{r.phone}</p></Td>
                  <Td>{r.village_id ? nameOf(villages[r.village_id]) : "—"}</Td>
                  <Td>{r.service_id ? nameOf(services[r.service_id]) : "—"}</Td>
                  <Td className="tabular-nums">{r.field_acres ? `${fmtNum(r.field_acres)} ${t("units.acres")}` : "—"}</Td>
                  <Td className="whitespace-nowrap">{fmtDate(r.preferred_date)} {r.time_window !== "any" && <span className="text-xs text-muted-foreground">· {t(`window.${r.time_window}`)}</span>}</Td>
                  <Td>
                    <Badge tone={r.source === "missed_call" ? "warning" : r.source === "voice_note" ? "accent" : r.source === "group" ? "soil" : "default"}>{t(`source.${r.source}`)}</Badge>
                    {r.audio_url && <a href={r.audio_url} target="_blank" rel="noreferrer" className="ml-1 inline-flex text-primary" title={t("requests.play_audio")}><Volume2 className="size-4" /></a>}
                  </Td>
                  <Td>{r.queue_position ? <Badge tone="primary">#{r.queue_position}</Badge> : "—"}{r.queue_override_reason && <Badge tone="warning" className="ml-1" title={r.queue_override_reason}>{t("queue.override")}</Badge>}</Td>
                  <Td><StatusBadge status={r.status} />{r.close_reason && <p className="mt-1 max-w-40 truncate text-xs text-muted-foreground" title={r.close_reason}>{r.close_reason}</p>}</Td>
                  <Td className="whitespace-nowrap text-right">
                    {(r.status === "callback_pending" || r.status === "new") && (
                      <>
                        <Button size="icon" variant="ghost" onClick={() => setEditing(r)} title={r.status === "callback_pending" ? t("requests.complete") : t("common.edit")}><Pencil /></Button>
                        {r.status === "new" && <Button size="icon" variant="ghost" onClick={() => void nav({ to: "/app/queue", search: { request: r.id } as never })} title={t("queue.schedule")}><CalendarPlus /></Button>}
                        <Button size="icon" variant="ghost" onClick={() => setClosing(r)} title={t("requests.close")}><X /></Button>
                      </>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>

      <Dialog open={dialog === "new"} onOpenChange={(o) => !o && setDialog(null)} title={t("requests.new")} className="max-w-2xl">
        <RequestForm key={JSON.stringify(prefill ?? {})} prefill={prefill} onDone={() => setDialog(null)} />
      </Dialog>
      <Dialog open={dialog === "voice"} onOpenChange={(o) => !o && setDialog(null)} title={t("requests.voice_note")}>
        <VoiceNote onResult={(p) => { setPrefill(p); setDialog("new"); }} />
      </Dialog>
      <Dialog open={dialog === "missed"} onOpenChange={(o) => !o && setDialog(null)} title={t("requests.log_missed")} description={t("requests.missed_hint")}
        footer={<Button loading={addMissed.isPending} onClick={missed.handleSubmit((v) => addMissed.mutate(v))}>{t("common.save")}</Button>}>
        <div className="grid gap-3">
          <Field label={t("common.phone")} error={missed.formState.errors.phone && t("validation.invalid_phone")}>
            <Input inputMode="tel" {...missed.register("phone", { required: true, pattern: /^[\d\s+]{10,14}$/ })} />
          </Field>
          <Field label={`${t("requests.farmer_name")} (${t("common.optional")})`}><Input {...missed.register("caller_name")} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={t("requests.complete")} className="max-w-2xl">
        {editing && <RequestForm existing={editing} onDone={() => setEditing(null)} />}
      </Dialog>
      <Dialog open={!!closing} onOpenChange={(o) => !o && setClosing(null)} title={t("requests.close")} description={t("requests.close_hint")}
        footer={<Button variant="destructive" loading={doClose.isPending} onClick={closeForm.handleSubmit((v) => doClose.mutate(v))}>{t("requests.close")}</Button>}>
        <Field label={t("common.reason")} error={closeForm.formState.errors.reason && t("validation.min_reason")}>
          <Textarea {...closeForm.register("reason", { required: true, minLength: 3 })} />
        </Field>
      </Dialog>
    </div>
  );
}
