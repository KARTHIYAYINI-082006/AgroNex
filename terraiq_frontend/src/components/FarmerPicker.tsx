import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { api, type Page } from "@/lib/api";
import type { Farmer } from "@/lib/types";
import { SearchInput } from "@/components/ui/misc";

/** Search farmers by name/phone and pick one. */
export function FarmerPicker({ value, onChange }: { value: Farmer | null; onChange: (f: Farmer | null) => void }) {
  const { t } = useTranslation();
  const [q, setQ] = React.useState("");
  const res = useQuery({
    queryKey: ["farmerSearch", q],
    queryFn: () => api<Page<Farmer>>("/farmers", { query: { q, page_size: 8 } }),
    enabled: q.trim().length >= 2,
  });
  if (value) {
    return (
      <div className="flex items-center justify-between rounded-lg border border-primary/40 bg-primary-soft/50 px-3 py-2 text-sm">
        <span><span className="font-medium">{value.name}</span> · {value.phone ?? "—"}</span>
        <button type="button" onClick={() => onChange(null)} className="rounded p-1 hover:bg-muted" aria-label={t("common.delete")}><X className="size-4" /></button>
      </div>
    );
  }
  return (
    <div className="relative">
      <SearchInput value={q} onChange={setQ} placeholder={t("farmers.search")} />
      {q.trim().length >= 2 && (
        <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
          {res.data?.items.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t("common.empty")}</p>}
          {res.data?.items.map((f) => (
            <button key={f.id} type="button" className="block w-full px-3 py-2 text-left text-sm hover:bg-muted cursor-pointer" onClick={() => { onChange(f); setQ(""); }}>
              <span className="font-medium">{f.name}</span> · {f.phone ?? "—"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
