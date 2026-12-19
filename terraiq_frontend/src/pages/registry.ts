import { lazy, type ComponentType } from "react";

/** Route path (relative to its section) → lazily loaded page. */
export const APP_PAGES: Record<string, ComponentType> = {
  requests: lazy(() => import("./staff/Requests")),
  farmers: lazy(() => import("./staff/Farmers")),
  queue: lazy(() => import("./staff/Queue")),
  board: lazy(() => import("./staff/Board")),
  bookings: lazy(() => import("./staff/Bookings")),
  availability: lazy(() => import("./staff/Availability")),
  tools: lazy(() => import("./staff/Tools")),
  maintenance: lazy(() => import("./staff/Maintenance")),
  dashboard: lazy(() => import("./owner/Dashboard")),
  reports: lazy(() => import("./owner/Reports")),
  outbox: lazy(() => import("./staff/Outbox")),
  billing: lazy(() => import("./staff/Billing")),
  dues: lazy(() => import("./staff/Dues")),
  diesel: lazy(() => import("./staff/Diesel")),
  finance: lazy(() => import("./owner/Finance")),
  masters: lazy(() => import("./owner/Masters")),
  settings: lazy(() => import("./owner/Settings")),
  audit: lazy(() => import("./owner/Audit")),
};

export const OP_PAGES: Record<string, ComponentType> = {
  "/": lazy(() => import("./operator/OpJobs")),
  "job/$bid": lazy(() => import("./operator/OpJob")),
  diesel: lazy(() => import("./operator/OpDiesel")),
  breakdown: lazy(() => import("./operator/OpBreakdown")),
};
export const MECH_PAGES: Record<string, ComponentType> = {
  "/": lazy(() => import("./mechanic/MechAlerts")),
  service: lazy(() => import("./mechanic/MechService")),
  log: lazy(() => import("./mechanic/MechLog")),
  parts: lazy(() => import("./mechanic/MechParts")),
};
export const PUBLIC_PAGES: Record<string, ComponentType> = {
  "/s/$token": lazy(() => import("./public/FarmerStatus")),
};
