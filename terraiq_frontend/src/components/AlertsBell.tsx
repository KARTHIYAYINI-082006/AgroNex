import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell } from "lucide-react";
import { api } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Empty } from "@/components/ui/misc";

type Alert = { id: number; template: string; subject: string | null; body: string; created_at: string; read_at: string | null };

/** In-app alerts for the signed-in user (service due, low stock, breakdowns, EMIs …). */
export function AlertsBell() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const q = useQuery({ queryKey: ["my-alerts"], queryFn: () => api<{ unread: number; items: Alert[] }>("/me/alerts"), refetchInterval: 60_000 });
  const markRead = async () => {
    await api("/me/alerts/read", { method: "POST" });
    void qc.invalidateQueries({ queryKey: ["my-alerts"] });
  };
  const unread = q.data?.unread ?? 0;
  return (
    <>
      <button onClick={() => setOpen(true)} className="relative rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label={t("alerts.title")} title={t("alerts.title")}>
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 font-bold text-white">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <Dialog open onOpenChange={(o) => { setOpen(o); if (!o && unread) void markRead(); }} title={t("alerts.title")} className="max-w-lg"
          footer={unread > 0 ? <Button variant="outline" onClick={() => void markRead()}>{t("alerts.mark_read")}</Button> : undefined}>
          {!q.data?.items.length ? <Empty hint={t("alerts.none")} /> : (
            <ul className="grid max-h-[60vh] gap-2 overflow-y-auto">
              {q.data.items.map((a) => (
                <li key={a.id} className={cn("rounded-lg border p-3 text-sm", !a.read_at && "border-primary/40 bg-primary-soft/40")}>
                  {a.subject && <p className="font-semibold">{a.subject}</p>}
                  <p className="whitespace-pre-wrap">{a.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
    </>
  );
}
