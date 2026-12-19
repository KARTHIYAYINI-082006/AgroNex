import { useTranslation } from "react-i18next";
import { Badge, type Tone } from "@/components/ui/card";

const TONES: Record<string, Tone> = {
  available: "success", ok: "success", completed: "success", confirmed: "success", paid: "success", fixed: "success",
  received: "success", sent: "success", returned: "success", approved: "success", kept: "success", done: "success",
  scheduled: "info", in_progress: "info", started: "info", new: "info", under_review: "info", acknowledged: "info", ended: "info",
  callback_pending: "warning", due_soon: "warning", partial: "warning", delayed: "warning", maintenance: "warning", fixing: "warning",
  applied: "accent", open: "accent", queued: "accent", demo: "accent", draft: "accent", checked_out: "accent", due_emi: "accent",
  breakdown: "danger", due: "danger", unpaid: "danger", failed: "danger", reported: "danger", overdue: "danger", damaged: "danger",
  cancelled: "default", closed: "default", retired: "default", void: "default", rejected: "danger", broken: "danger",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const { t } = useTranslation();
  return <Badge tone={TONES[status] ?? "default"} className={className}>{t(`status.${status}`, { defaultValue: status })}</Badge>;
}
