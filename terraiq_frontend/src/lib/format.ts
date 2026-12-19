import i18n from "./i18n";

const TZ = "Asia/Kolkata";
const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });
const num = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

export const fmtINR = (v: number | string | null | undefined) => inr.format(Number(v ?? 0));
export const fmtNum = (v: number | string | null | undefined, digits = 2) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(Number(v ?? 0));
export const fmtInt = (v: number | string | null | undefined) => num.format(Math.round(Number(v ?? 0)));

const loc = () => (i18n.language === "hi" ? "hi-IN-u-nu-latn" : "en-IN");

export function fmtDate(v: string | Date | null | undefined) {
  if (!v) return "—";
  const d = typeof v === "string" && v.length === 10 ? new Date(`${v}T00:00:00+05:30`) : new Date(v);
  return new Intl.DateTimeFormat(loc(), { day: "2-digit", month: "short", year: "numeric", timeZone: TZ }).format(d);
}

export function fmtDateTime(v: string | Date | null | undefined) {
  if (!v) return "—";
  return new Intl.DateTimeFormat(loc(), {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: TZ,
  }).format(new Date(v));
}

export function fmtTime(v: string | Date | null | undefined) {
  if (!v) return "—";
  return new Intl.DateTimeFormat(loc(), { hour: "2-digit", minute: "2-digit", hour12: true, timeZone: TZ }).format(new Date(v));
}

/** YYYY-MM-DD for "today" in IST. */
export function todayIST(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Convert a date (YYYY-MM-DD) + time (HH:MM) in IST to an ISO string. */
export function istToISO(date: string, time: string) {
  return new Date(`${date}T${time}:00+05:30`).toISOString();
}

/** ISO → value for <input type="datetime-local"> in IST. */
export function isoToLocalInput(iso: string) {
  const d = new Date(new Date(iso).getTime() + 5.5 * 3600000);
  return d.toISOString().slice(0, 16);
}

export const localInputToISO = (v: string) => new Date(`${v}:00+05:30`).toISOString();
