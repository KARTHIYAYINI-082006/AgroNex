import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell, BellRing } from "lucide-react";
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
      <button onClick={() => setOpen(true)} className="group relative grid size-10 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground cursor-pointer sm:size-9" aria-label={t("alerts.title")} title={t("alerts.title")}>
        {unread > 0 ? <BellRing className="size-[18px] origin-top text-foreground group-hover:animate-sway" /> : <Bell className="size-[18px]" />}
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-4 rounded-full bg-destructive px-1 text-center font-mono text-[9px] leading-4 font-bold text-white ring-2 ring-background">{unread > 99 ? "99+" : unread}</span>
        )}
      </button>
      {open && (
        <Dialog open onOpenChange={(o) => { setOpen(o); if (!o && unread) void markRead(); }} title={t("alerts.title")} className="sm:max-w-lg"
          footer={unread > 0 ? <Button variant="outline" onClick={() => void markRead()}>{t("alerts.mark_read")}</Button> : undefined}>
          {!q.data?.items.length ? <Empty hint={t("alerts.none")} icon={<Bell />} /> : (
            <ul className="grid gap-2">
              {q.data.items.map((a) => (
                <li key={a.id} className={cn("relative rounded-2xl border p-3.5 pl-4 text-[13px]", a.read_at ? "border-border bg-card" : "border-primary/25 bg-primary-soft/60")}>
                  {!a.read_at && <span aria-hidden className="absolute top-4 left-1.5 size-1.5 rounded-full bg-primary" />}
                  {a.subject && <p className="font-semibold">{a.subject}</p>}
                  <p className="whitespace-pre-wrap text-foreground/85">{a.body}</p>
                  <p className="mt-1.5 text-[11.5px] text-muted-foreground">{fmtDateTime(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Dialog>
      )}
    </>
  );
}
