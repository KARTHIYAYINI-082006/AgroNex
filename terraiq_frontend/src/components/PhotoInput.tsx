import * as React from "react";
import { useTranslation } from "react-i18next";
import { Camera, X } from "lucide-react";
import { toast } from "sonner";

/** Camera capture on phones (accept image, back camera); shows a preview. */
export function PhotoInput({ value, onChange, label }: { value: File | null; onChange: (f: File | null) => void; label?: string }) {
  const { t } = useTranslation();
  const ref = React.useRef<HTMLInputElement>(null);
  const url = React.useMemo(() => (value ? URL.createObjectURL(value) : null), [value]);
  React.useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return (
    <div>
      <input ref={ref} type="file" accept="image/*" capture="environment" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0] ?? null; if (f && f.size > 8 * 1024 * 1024) { toast.error(t("photo.too_big")); return; } onChange(f); e.target.value = ""; }} />
      {url ? (
        <div className="relative overflow-hidden rounded-xl border border-border">
          <img src={url} alt="" className="max-h-56 w-full object-cover" />
          <button type="button" onClick={() => onChange(null)} className="absolute right-2 top-2 rounded-full bg-black/60 p-1.5 text-white" aria-label={t("common.delete")}><X className="size-4" /></button>
        </div>
      ) : (
        <button type="button" onClick={() => ref.current?.click()}
          className="flex h-28 w-full flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-input bg-muted/40 text-sm font-medium text-muted-foreground cursor-pointer">
          <Camera className="size-7" />{label ?? t("common.take_photo")}
        </button>
      )}
    </div>
  );
}
