import * as React from "react";
import { useTranslation } from "react-i18next";
import { api, type Page } from "@/lib/api";
import type { User } from "@/lib/auth";
import type { Group, Machine, Season, Service, Tool, Village } from "@/lib/types";
import { byId, useVillages } from "@/lib/queries";
import { nameOf } from "@/lib/i18n";
import { fmtDate, fmtINR, fmtNum } from "@/lib/format";
import { CrudTab } from "@/components/CrudTab";
import { PageHeader, Tabs } from "@/components/ui/misc";
import { StatusBadge } from "@/components/StatusBadge";
import { Badge } from "@/components/ui/card";

const MACHINE_TYPES = ["tractor", "seed_drill", "harvester", "straw_reaper"];

export default function Masters() {
  const { t } = useTranslation();
  const [tab, setTab] = React.useState("machines");
  const villages = useVillages();
  const vmap = byId(villages.data);
  const villageOpts = (villages.data ?? []).map((v) => ({ value: v.id, label: nameOf(v) }));

  return (
    <div>
      <PageHeader title={t("nav.masters")} subtitle={t("masters.subtitle")} />
      <Tabs value={tab} onValueChange={setTab} tabs={["machines", "tools", "users", "services", "villages", "groups", "seasons"].map((v) => ({ value: v, label: t(`masters.tab_${v}`) }))} />

      {tab === "machines" && (
        <CrudTab<Machine> title={t("masters.tab_machines")} queryKey={["machines", "all"]} list={() => api<Machine[]>("/machines")}
          searchText={(m) => `${m.code} ${m.name} ${m.type}`} createPath="/machines" updatePath={(m) => `/machines/${m.id}`}
          columns={[
            { label: t("masters.code"), render: (m) => <span className="font-medium">{m.code}</span> },
            { label: t("common.name"), render: (m) => m.name },
            { label: t("masters.type"), render: (m) => t(`machine_type.${m.type}`) },
            { label: t("common.status"), render: (m) => <StatusBadge status={m.status} /> },
            { label: t("masters.engine_hours"), render: (m) => fmtNum(m.engine_hours, 1), className: "tabular-nums" },
            { label: t("masters.service"), render: (m) => <StatusBadge status={m.service_state} /> },
            { label: t("masters.purchase_cost"), render: (m) => (m.purchase_cost ? fmtINR(m.purchase_cost) : "—") },
          ]}
          fields={[
            { name: "code", label: t("masters.code"), required: true, createOnly: true },
            { name: "name", label: t("common.name"), required: true },
            { name: "type", label: t("masters.type"), type: "select", required: true, createOnly: true, options: MACHINE_TYPES.map((x) => ({ value: x, label: t(`machine_type.${x}`) })) },
            { name: "status", label: t("common.status"), type: "select", editOnly: true, options: ["available", "maintenance", "breakdown", "retired"].map((x) => ({ value: x, label: t(`status.${x}`) })) },
            { name: "model", label: t("masters.model") },
            { name: "registration_no", label: t("masters.registration_no") },
            { name: "engine_hours", label: t("masters.engine_hours"), type: "number", createOnly: true },
            { name: "last_service_engine_hours", label: t("masters.last_service_hours"), type: "number", createOnly: true },
            { name: "service_interval_hours", label: t("masters.service_interval"), type: "number" },
            { name: "purchase_cost", label: t("masters.purchase_cost"), type: "number" },
            { name: "purchase_date", label: t("masters.purchase_date"), type: "date" },
            { name: "notes", label: t("common.notes"), span: 2 },
          ]} />
      )}

      {tab === "tools" && (
        <CrudTab<Tool> title={t("masters.tab_tools")} queryKey={["tools", "all"]} list={() => api<Tool[]>("/tools")}
          searchText={(x) => `${x.code} ${x.name}`} createPath="/tools" updatePath={(x) => `/tools/${x.id}`}
          columns={[
            { label: t("masters.code"), render: (x) => <span className="font-medium">{x.code}</span> },
            { label: t("common.name"), render: (x) => x.name },
            { label: t("masters.type"), render: (x) => t(`tool_type.${x.type}`) },
            { label: t("common.status"), render: (x) => <StatusBadge status={x.status} /> },
            { label: t("tools.condition"), render: (x) => x.condition_note ?? "—" },
          ]}
          fields={[
            { name: "code", label: t("masters.code"), required: true, createOnly: true },
            { name: "type", label: t("masters.type"), type: "select", required: true, createOnly: true, options: ["battery_sprayer", "water_pump"].map((x) => ({ value: x, label: t(`tool_type.${x}`) })) },
            { name: "name", label: t("common.name"), required: true },
            { name: "status", label: t("common.status"), type: "select", editOnly: true, options: ["available", "damaged", "retired"].map((x) => ({ value: x, label: t(`status.${x}`) })) },
            { name: "condition_note", label: t("tools.condition"), span: 2 },
          ]} />
      )}

      {tab === "users" && (
        <CrudTab<User> title={t("masters.tab_users")} queryKey={["users", "all"]} list={() => api<Page<User>>("/users", { query: { page_size: 200 } }).then((p) => p.items)}
          searchText={(u) => `${u.name} ${u.phone} ${u.email ?? ""}`} createPath="/users" updatePath={(u) => `/users/${u.id}`}
          toForm={(u) => ({ ...u, password: "" })}
          columns={[
            { label: t("common.name"), render: (u) => <span className="font-medium">{u.name}</span> },
            { label: t("masters.role"), render: (u) => <Badge tone="primary">{t(`roles.${u.role}`)}</Badge> },
            { label: t("common.phone"), render: (u) => u.phone },
            { label: t("common.email"), render: (u) => u.email ?? "—" },
            { label: t("masters.pay_rate"), render: (u) => (u.role === "operator" ? `${fmtINR(u.hourly_pay_rate)}/${t("units.hour")}` : "—") },
            { label: t("common.language"), render: (u) => (u.preferred_language === "hi" ? "हिंदी" : "English") },
            { label: t("common.status"), render: (u) => <StatusBadge status={u.active ? "available" : "retired"} /> },
          ]}
          fields={[
            { name: "name", label: t("common.name"), required: true },
            { name: "phone", label: t("common.phone"), type: "tel", required: true },
            { name: "email", label: t("common.email"), type: "email" },
            { name: "role", label: t("masters.role"), type: "select", required: true, createOnly: true, options: ["staff", "operator", "mechanic", "owner"].map((x) => ({ value: x, label: t(`roles.${x}`) })) },
            { name: "preferred_language", label: t("common.language"), type: "select", options: [{ value: "en", label: "English" }, { value: "hi", label: "हिंदी" }] },
            { name: "hourly_pay_rate", label: t("masters.pay_rate"), type: "number" },
            { name: "home_village_id", label: t("common.village"), type: "select", options: villageOpts },
            { name: "password", label: t("auth.password"), type: "password" },
            { name: "active", label: t("masters.active"), type: "checkbox" },
          ]} />
      )}

      {tab === "services" && (
        <CrudTab<Service> title={t("masters.tab_services")} queryKey={["services"]} list={() => api<Service[]>("/services")}
          updatePath={(s) => `/services/${s.id}`}
          columns={[
            { label: t("common.name"), render: (s) => <span className="font-medium">{nameOf(s)}</span> },
            { label: t("masters.rate"), render: (s) => `${fmtINR(s.rate)} / ${t(`units.${s.unit}`)}` },
            { label: t("masters.acres_per_hour"), render: (s) => s.acres_per_hour ?? "—" },
            { label: t("masters.deposit"), render: (s) => (Number(s.deposit) ? fmtINR(s.deposit) : "—") },
            { label: t("masters.late_fee"), render: (s) => (Number(s.late_fee_per_day) ? fmtINR(s.late_fee_per_day) : "—") },
            { label: t("common.status"), render: (s) => <StatusBadge status={s.active ? "available" : "retired"} /> },
          ]}
          fields={[
            { name: "name_en", label: t("masters.name_en"), required: true },
            { name: "name_hi", label: t("masters.name_hi"), required: true },
            { name: "rate", label: t("masters.rate"), type: "number", required: true },
            { name: "acres_per_hour", label: t("masters.acres_per_hour"), type: "number" },
            { name: "deposit", label: t("masters.deposit"), type: "number" },
            { name: "late_fee_per_day", label: t("masters.late_fee"), type: "number" },
            { name: "active", label: t("masters.active"), type: "checkbox" },
          ]} />
      )}

      {tab === "villages" && (
        <CrudTab<Village> title={t("masters.tab_villages")} queryKey={["villages"]} list={() => api<Village[]>("/villages")}
          searchText={(v) => `${v.name_en} ${v.name_hi}`} createPath="/villages" updatePath={(v) => `/villages/${v.id}`} updateMethod="PUT"
          columns={[
            { label: t("masters.name_en"), render: (v) => <span className="font-medium">{v.name_en}</span> },
            { label: t("masters.name_hi"), render: (v) => v.name_hi },
            { label: t("masters.district"), render: (v) => v.district },
            { label: t("masters.bigha_to_acre"), render: (v) => fmtNum(v.bigha_to_acre, 4) },
            { label: t("masters.lat_lng"), render: (v) => `${fmtNum(v.lat, 4)}, ${fmtNum(v.lng, 4)}` },
          ]}
          fields={[
            { name: "name_en", label: t("masters.name_en"), required: true },
            { name: "name_hi", label: t("masters.name_hi"), required: true },
            { name: "district", label: t("masters.district"), required: true },
            { name: "bigha_to_acre", label: t("masters.bigha_to_acre"), type: "number", required: true },
            { name: "lat", label: t("masters.lat"), type: "number", required: true },
            { name: "lng", label: t("masters.lng"), type: "number", required: true },
          ]} />
      )}

      {tab === "groups" && (
        <CrudTab<Group> title={t("masters.tab_groups")} queryKey={["groups"]} list={() => api<Group[]>("/groups")}
          searchText={(g) => `${g.name} ${g.leader_name ?? ""}`} createPath="/groups" updatePath={(g) => `/groups/${g.id}`} updateMethod="PUT"
          columns={[
            { label: t("common.name"), render: (g) => <span className="font-medium">{g.name}</span> },
            { label: t("common.village"), render: (g) => (g.village_id ? nameOf(vmap[g.village_id]) : "—") },
            { label: t("masters.leader"), render: (g) => `${g.leader_name ?? "—"} ${g.leader_phone ?? ""}` },
            { label: t("masters.discount"), render: (g) => `${fmtNum(g.discount_pct)}%` },
          ]}
          fields={[
            { name: "name", label: t("common.name"), required: true },
            { name: "village_id", label: t("common.village"), type: "select", options: villageOpts },
            { name: "leader_name", label: t("masters.leader") },
            { name: "leader_phone", label: t("common.phone"), type: "tel" },
            { name: "discount_pct", label: t("masters.discount"), type: "number", required: true },
            { name: "active", label: t("masters.active"), type: "checkbox" },
          ]} />
      )}

      {tab === "seasons" && (
        <CrudTab<Season> title={t("masters.tab_seasons")} queryKey={["seasons"]} list={() => api<Season[]>("/seasons")}
          createPath="/seasons" updatePath={(s) => `/seasons/${s.id}`} updateMethod="PUT"
          columns={[
            { label: t("common.name"), render: (s) => <span className="font-medium">{nameOf(s)}</span> },
            { label: t("masters.season_code"), render: (s) => t(`season.${s.code}`) },
            { label: t("common.from"), render: (s) => fmtDate(s.start_date) },
            { label: t("common.to"), render: (s) => fmtDate(s.end_date) },
          ]}
          fields={[
            { name: "code", label: t("masters.season_code"), type: "select", required: true, options: ["kharif", "rabi", "zaid"].map((x) => ({ value: x, label: t(`season.${x}`) })) },
            { name: "name_en", label: t("masters.name_en"), required: true },
            { name: "name_hi", label: t("masters.name_hi"), required: true },
            { name: "start_date", label: t("common.from"), type: "date", required: true },
            { name: "end_date", label: t("common.to"), type: "date", required: true },
          ]} />
      )}
    </div>
  );
}
