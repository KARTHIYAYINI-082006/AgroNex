import i18n from "./i18n";

export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "http://localhost:8000";
const TOKEN_KEY = "terraiq.token";

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  status: number;
  code: string;
  message_en: string;
  message_hi: string;
  details: unknown;
  constructor(status: number, body: { code?: string; message_en?: string; message_hi?: string; details?: unknown }) {
    super(body.message_en ?? `HTTP ${status}`);
    this.status = status;
    this.code = body.code ?? "server_error";
    this.message_en = body.message_en ?? i18n.t("errors.server_error", { lng: "en" });
    this.message_hi = body.message_hi ?? i18n.t("errors.server_error", { lng: "hi" });
    this.details = body.details;
  }
}

/** Localized message for any error (uses the selected UI language). */
export function errorText(err: unknown): string {
  if (err instanceof ApiError) return i18n.language === "hi" ? err.message_hi : err.message_en;
  return i18n.t("errors.network");
}

type Opts = { method?: string; body?: unknown; form?: FormData; query?: Record<string, unknown>; raw?: boolean };

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<T> {
  const url = new URL(`${API_URL}/api/v1${path}`);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    }
  }
  const headers: Record<string, string> = {};
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  let res: Response;
  try {
    res = await fetch(url, { method: opts.method ?? (body ? "POST" : "GET"), headers, body });
  } catch {
    throw new ApiError(0, { code: "network", message_en: i18n.t("errors.network", { lng: "en" }), message_hi: i18n.t("errors.network", { lng: "hi" }) });
  }
  if (res.status === 401 && token && !path.startsWith("/auth/login")) {
    tokenStore.clear();
    if (!location.pathname.startsWith("/login")) location.href = "/login";
  }
  if (!res.ok) {
    let data = {};
    try { data = await res.json(); } catch { /* not json */ }
    throw new ApiError(res.status, data);
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get("content-type") ?? "";
  return (ct.includes("application/json") ? res.json() : res.text()) as Promise<T>;
}

/** Download a protected file (PDF/CSV) using the auth header. */
export async function download(path: string, filename: string, query?: Record<string, unknown>) {
  const res = await api<Response>(path, { raw: true, query });
  const blob = await res.blob();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export type Page<T> = { items: T[]; total: number; page: number; page_size: number };
