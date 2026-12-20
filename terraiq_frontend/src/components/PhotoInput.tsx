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
        <div className="relative animate-pop-in overflow-hidden rounded-2xl border border-border shadow-soft">
          <img src={url} alt="" className="max-h-56 w-full object-cover" />
          <button type="button" onClick={() => onChange(null)} className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-forest/70 text-white backdrop-blur transition hover:bg-destructive" aria-label={t("common.delete")}><X className="size-4" /></button>
        </div>
      ) : (
        <button type="button" onClick={() => ref.current?.click()}
          className="group flex h-32 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 bg-primary-soft/40 text-[15px] font-semibold text-primary transition hover:border-primary/60 hover:bg-primary-soft active:scale-[0.99] cursor-pointer">
          <span className="grid size-12 place-items-center rounded-full bg-card shadow-soft transition-transform group-hover:scale-110"><Camera className="size-6" /></span>{label ?? t("common.take_photo")}
        </button>
      )}
    </div>
  );
}
