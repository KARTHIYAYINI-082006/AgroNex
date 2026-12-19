import * as React from "react";
import { useForm } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Booking, BookingRequest } from "@/lib/types";
import { useAct, useMachines, useServices, useUsers } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtDateTime, fmtNum, isoToLocalInput, localInputToISO } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Badge } from "@/components/ui/card";
import { Spinner } from "@/components/ui/misc";

type Suggest = { start: string; end: string; blocked_from: string; travel_minutes: number; machine_id: number; implement_id: number | null; operator_id: number } | null;
type F = { start: string; machine_id: string; implement_id: string; operator_id: string; reason: string };

/** Schedule a request (mode=book) or move a booking (mode=move). Prefills with the earliest feasible slot. */
export function ScheduleDialog({ request, booking, onClose }: { request?: BookingRequest; booking?: Booking; onClose: () => void }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const services = useServices();
  const serviceId = request?.service_id ?? booking?.service_id;
  const service = services.data?.find((s) => s.id === serviceId);
  const machines = useMachines(service?.machine_type ?? undefined);
  const implementsQ = useMachines(service?.implement_type ?? "none");
  const ops = useUsers("operator");
  const form = useForm<F>();

  const sug = useQuery({
    queryKey: ["suggest", request?.id],
    queryFn: () => api<Suggest>(`/requests/${request!.id}/suggest`),
    enabled: !!request,
  });

  React.useEffect(() => {
    if (booking) {
      form.reset({ start: isoToLocalInput(booking.scheduled_start), machine_id: String(booking.machine_id), implement_id: booking.implement_id ? String(booking.implement_id) : "", operator_id: String(booking.operator_id), reason: "" });
    } else if (sug.data) {
      form.reset({ start: isoToLocalInput(sug.data.start), machine_id: String(sug.data.machine_id), implement_id: sug.data.implement_id ? String(sug.data.implement_id) : "", operator_id: String(sug.data.operator_id), reason: "" });
    }
  }, [booking, sug.data, form]);

  const save = useAct((v: F) => {
    const body = {
      start: localInputToISO(v.start), machine_id: Number(v.machine_id), implement_id: v.implement_id ? Number(v.implement_id) : null,
      operator_id: Number(v.operator_id),
    };
    if (booking) return api(`/bookings/${booking.id}/reschedule`, { body: { ...body, reason: v.reason } });
    return api("/bookings", { body: { ...body, request_id: request!.id, override_reason: v.reason || null } });
  }, { invalidate: [["queue"], ["requests"], ["bookings"], ["board"], ["counters"], ["groupBookings"]], success: booking ? t("schedule.moved") : t("schedule.booked"), onSuccess: onClose });

  const isOwner = user?.role === "owner";
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} className="max-w-xl"
      title={booking ? t("schedule.move_title") : t("schedule.title")}
      description={request ? `${request.farmer_name ?? request.phone} · ${nameOf(service)} · ${fmtNum(request.field_acres)} ${t("units.acres")}` : booking ? `${booking.farmer_name} · ${nameOf(service)}` : undefined}
      footer={<>
        <Button variant="outline" onClick={onClose}>{t("common.cancel")}</Button>
        <Button loading={save.isPending} onClick={form.handleSubmit((v) => save.mutate(v))}>{booking ? t("schedule.move") : t("schedule.book")}</Button>
      </>}>
      {request && (
        <div className="mb-4 rounded-lg bg-primary-soft/60 p-3 text-sm">
          {sug.isLoading ? <span className="flex items-center gap-2"><Spinner className="size-4" /> {t("schedule.finding")}</span>
            : sug.data ? (
              <span className="flex flex-wrap items-center gap-2"><Sparkles className="size-4 text-primary" />
                {t("schedule.suggested", { time: fmtDateTime(sug.data.start) })}
                <Badge tone="info">{t("schedule.travel", { m: sug.data.travel_minutes })}</Badge>
              </span>
            ) : <span className="text-warning">{t("schedule.no_slot")}</span>}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("schedule.start")} className="sm:col-span-2"><Input type="datetime-local" {...form.register("start", { required: true })} /></Field>
        <Field label={t(`machine_type.${service?.machine_type ?? "tractor"}`)}>
          <Select {...form.register("machine_id", { required: true })}>
            <option value="">{t("common.choose")}</option>
            {machines.data?.map((m) => <option key={m.id} value={m.id} disabled={m.status !== "available"}>{m.code} · {t(`status.${m.status}`)}{m.service_state !== "ok" ? ` · ${t(`status.${m.service_state}`)}` : ""}</option>)}
          </Select>
        </Field>
        {service?.implement_type && (
          <Field label={t(`machine_type.${service.implement_type}`)}>
            <Select {...form.register("implement_id", { required: true })}>
              <option value="">{t("common.choose")}</option>
              {implementsQ.data?.map((m) => <option key={m.id} value={m.id} disabled={m.status !== "available"}>{m.code} · {t(`status.${m.status}`)}</option>)}
            </Select>
          </Field>
        )}
        <Field label={t("roles.operator")}>
          <Select {...form.register("operator_id", { required: true })}>
            <option value="">{t("common.choose")}</option>
            {ops.data?.filter((o) => o.active).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        {(booking || isOwner) && (
          <Field className="sm:col-span-2" label={booking ? t("common.reason") : t("schedule.override_reason")}
            hint={booking ? undefined : t("schedule.override_hint")} error={form.formState.errors.reason && t("validation.min_reason")}>
            <Textarea rows={2} {...form.register("reason", { required: !!booking, minLength: booking ? 3 : 0 })} />
          </Field>
        )}
      </div>
    </Dialog>
  );
}
