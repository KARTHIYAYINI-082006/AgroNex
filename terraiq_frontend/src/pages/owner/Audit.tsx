import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { api, type Page } from "@/lib/api";
import { byId, useUsers } from "@/lib/queries";
import { fmtDateTime } from "@/lib/format";
import { PageHeader, Pager, QueryState, SearchInput, Table, Td } from "@/components/ui/misc";
import { Badge } from "@/components/ui/card";

type Audit = { id: number; actor_id: number | null; action: string; entity_type: string; entity_id: number | null; reason: string | null; data: Record<string, unknown> | null; created_at: string };

export default function AuditPage() {
  const { t } = useTranslation();
  const [page, setPage] = React.useState(1);
  const [action, setAction] = React.useState("");
  const users = byId(useUsers().data);
  const q = useQuery({
    queryKey: ["audit", page, action],
    queryFn: () => api<Page<Audit>>("/audit-log", { query: { page, page_size: 50, action } }),
  });
  return (
    <div>
      <PageHeader title={t("nav.audit")} subtitle={t("audit.subtitle")} />
      <SearchInput value={action} onChange={(v) => { setAction(v); setPage(1); }} className="mb-3 w-full sm:w-72" placeholder={t("audit.filter_action")} />
      <QueryState q={q} empty={(d) => d.items.length === 0}>
        {(d) => (
          <>
            <Table head={[t("common.date"), t("audit.actor"), t("audit.action"), t("audit.entity"), t("common.reason"), t("audit.data")]}>
              {d.items.map((a) => (
                <tr key={a.id} className="align-top">
                  <Td className="whitespace-nowrap">{fmtDateTime(a.created_at)}</Td>
                  <Td>{a.actor_id ? users[a.actor_id]?.name ?? `#${a.actor_id}` : t("audit.system")}</Td>
                  <Td><Badge tone="primary">{a.action}</Badge></Td>
                  <Td>{a.entity_type}{a.entity_id ? ` #${a.entity_id}` : ""}</Td>
                  <Td className="max-w-xs">{a.reason ?? "—"}</Td>
                  <Td className="max-w-sm"><code className="break-all text-xs text-muted-foreground">{a.data ? JSON.stringify(a.data) : ""}</code></Td>
                </tr>
              ))}
            </Table>
            <Pager page={page} total={d.total} pageSize={d.page_size} onPage={setPage} />
          </>
        )}
      </QueryState>
    </div>
  );
}
