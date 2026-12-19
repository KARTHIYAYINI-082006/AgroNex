import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Mail, MessageSquare, RotateCcw, Smartphone } from "lucide-react";
import { api, type Page } from "@/lib/api";
import type { Farmer } from "@/lib/types";
import { useAct, useSettings } from "@/lib/queries";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, StatCard } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/form";
import { PageHeader, Pager, QueryState, SearchInput, Table, Tabs, Td } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { FarmerPicker } from "@/components/FarmerPicker";

type Note = {
  id: number; channel: "sms" | "email"; recipient: string; template: string; language: string; subject: string | null; body: string; status: string;
  error: string | null; farmer_id: number | null; farmer_name: string | null; created_at: string; sent_at: string | null;
};

export default function Outbox() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("all");
  const stats = useQuery({ queryKey: ["outbox-stats"], queryFn: () => api<{ items: { channel: string; status: string; count: number }[] }>("/notifications/stats") });
  const n = (ch: string, st?: string) => stats.data?.items.filter((x) => x.channel === ch && (!st || x.status === st)).reduce((s, x) => s + x.count, 0) ?? 0;
  return (
    <div className="grid gap-4">
      <PageHeader title={t("nav.outbox")} subtitle={t("outbox.subtitle")} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label={t("outbox.sms_total")} value={n("sms")} icon={<MessageSquare />} tone="primary" />
        <StatCard label={t("outbox.sms_demo")} value={n("sms", "demo")} hint={t("outbox.demo_hint")} tone="accent" />
        <StatCard label={t("outbox.email_total")} value={n("email")} icon={<Mail />} tone="info" />
        <StatCard label={t("status.failed")} value={n("sms", "failed") + n("email", "failed")} tone="danger" onClick={() => setTab("failed")} />
      </div>
      <Tabs value={tab} onValueChange={setTab} tabs={[{ value: "all", label: t("outbox.tab_all") }, { value: "failed", label: t("status.failed") }, { value: "phone", label: t("outbox.tab_phone") }]} />
      {tab === "phone" ? <FarmerPhone /> : <List failedOnly={tab === "failed"} />}
    </div>
  );
}

function List({ failedOnly }: { failedOnly: boolean }) {
  const { t } = useTranslation();
  const [channel, setChannel] = React.useState("");
  const [q, setQ] = React.useState("");
  const [page, setPage] = React.useState(1);
  const list = useQuery({ queryKey: ["outbox", channel, failedOnly, q, page],
    queryFn: () => api<Page<Note>>("/notifications", { query: { channel, status: failedOnly ? "failed" : "", q, page } }) });
  const retry = useAct((id: number) => api(`/notifications/${id}/retry`, { method: "POST" }), { invalidate: [["outbox"], ["outbox-stats"]], success: t("outbox.retrying") });
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Select value={channel} onChange={(e) => { setChannel(e.target.value); setPage(1); }} className="w-full sm:w-40">
          <option value="">{t("common.all")}</option><option value="sms">SMS</option><option value="email">{t("common.email")}</option>
        </Select>
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} className="w-full sm:w-72" placeholder={t("outbox.search")} />
      </div>
      <QueryState q={list} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("common.time"), t("outbox.to"), t("outbox.message"), t("common.status"), ""]}>
              {d.items.map((x) => (
                <tr key={x.id}>
                  <Td className="whitespace-nowrap text-xs">{fmtDateTime(x.created_at)}</Td>
                  <Td>
                    <span className="flex items-center gap-1">{x.channel === "sms" ? <Smartphone className="size-3.5" /> : <Mail className="size-3.5" />}{x.farmer_name ?? x.recipient}</span>
                    <p className="text-xs text-muted-foreground">{x.recipient} · {t(`outbox.t_${x.template}`, { defaultValue: x.template })}</p>
                  </Td>
                  <Td className="max-w-md text-xs">
                    {x.subject && <p className="font-medium">{x.subject}</p>}
                    <p className="line-clamp-3 whitespace-pre-wrap">{x.channel === "email" ? x.body.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ") : x.body}</p>
                    {x.error && <p className="text-destructive">{x.error}</p>}
                  </Td>
                  <Td><StatusBadge status={x.status} /></Td>
                  <Td>{x.status === "failed" && <Button size="sm" variant="outline" onClick={() => retry.mutate(x.id)}><RotateCcw /> {t("common.retry")}</Button>}</Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
    </>
  );
}

/** What the farmer actually received, shown as a phone's message thread. */
function FarmerPhone() {
  const { t } = useTranslation();
  const settings = useSettings();
  const [farmer, setFarmer] = React.useState<Farmer | null>(null);
  const msgs = useQuery({ queryKey: ["outbox", "farmer", farmer?.id], enabled: !!farmer,
    queryFn: () => api<Page<Note>>("/notifications", { query: { farmer_id: farmer!.id, channel: "sms", page_size: 100 } }) });
  return (
    <div className="grid gap-4 md:grid-cols-[20rem_1fr]">
      <Field label={t("requests.farmer")}><FarmerPicker value={farmer} onChange={setFarmer} /></Field>
      {farmer && (
        <Card className="mx-auto w-full max-w-sm overflow-hidden rounded-[2rem] border-8 border-foreground/80 p-0">
          <div className="bg-primary px-4 py-3 text-primary-foreground">
            <p className="text-sm font-semibold">{String(settings.data?.business_name ?? "")}</p>
            <p className="text-xs opacity-80">{farmer.phone ?? t("billing.no_phone")}</p>
          </div>
          <div className="flex h-[28rem] flex-col-reverse gap-2 overflow-y-auto bg-muted p-3">
            <QueryState q={msgs} empty={(d) => d.items.length === 0} emptyHint={t("outbox.no_sms")}>
              {(d) => (
                <>
                  {d.items.map((m) => (
                    <div key={m.id} className={cn("max-w-[85%] self-start rounded-2xl rounded-tl-sm bg-card p-3 text-sm shadow-sm", m.status === "failed" && "border border-destructive")}>
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">{fmtDateTime(m.created_at)} {m.status !== "sent" && <Badge className="px-1 py-0 text-[10px]" tone={m.status === "failed" ? "danger" : "accent"}>{t(`status.${m.status}`)}</Badge>}</p>
                    </div>
                  ))}
                </>
              )}
            </QueryState>
          </div>
        </Card>
      )}
    </div>
  );
}
