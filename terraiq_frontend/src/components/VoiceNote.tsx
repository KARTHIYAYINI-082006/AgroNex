import * as React from "react";
import { useTranslation } from "react-i18next";
import { Mic, Square, Upload } from "lucide-react";
import { toast } from "sonner";
import { api, errorText } from "@/lib/api";
import i18n from "@/lib/i18n";
import type { Farmer } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/misc";
import type { RequestPrefill } from "./RequestForm";

type VoiceOut = {
  audio_url: string | null; transcript: string | null; language: string | null;
  extraction: { farmer_name: string | null; phone: string | null; village: string | null; field_size: number | null; unit: "acre" | "bigha" | null;
    crop: string | null; service: string | null; preferred_date: string | null; language: "hi" | "en" | null; notes: string | null } | null;
  matched_farmer: Farmer | null; matched_village_id: number | null; matched_service_id: number | null;
  error: { code: string; message_en: string; message_hi: string } | null;
};

/** Upload or record (MediaRecorder) a voice note → transcript + extracted fields → prefill. */
export function VoiceNote({ onResult }: { onResult: (p: RequestPrefill) => void }) {
  const { t } = useTranslation();
  const [busy, setBusy] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const [seconds, setSeconds] = React.useState(0);
  const rec = React.useRef<MediaRecorder | null>(null);
  const chunks = React.useRef<Blob[]>([]);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [recording]);

  const process = async (blob: Blob, name: string) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", blob, name);
      const r = await api<VoiceOut>("/requests/voice", { form: fd });
      if (r.error) toast.warning(i18n.language === "hi" ? r.error.message_hi : r.error.message_en);
      const e = r.extraction;
      onResult({
        source: "voice_note", audio_url: r.audio_url, transcript: r.transcript, farmer: r.matched_farmer,
        phone: r.matched_farmer?.phone ?? e?.phone ?? "", caller_name: e?.farmer_name ?? "",
        village_id: r.matched_farmer?.village_id ?? r.matched_village_id, service_id: r.matched_service_id,
        crop: e?.crop ?? null, preferred_date: e?.preferred_date ?? null, preferred_language: e?.language ?? "hi",
        size_value: e?.field_size ?? null, size_unit: e?.unit ?? null,
        notes: [e?.village && !r.matched_village_id ? `${t("common.village")}: ${e.village}` : null, e?.notes].filter(Boolean).join(" · ") || null,
      });
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "audio/mp4";
      const r = new MediaRecorder(stream, { mimeType: mime });
      chunks.current = [];
      r.ondataavailable = (ev) => ev.data.size && chunks.current.push(ev.data);
      r.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        void process(new Blob(chunks.current, { type: mime }), mime === "audio/webm" ? "voice.webm" : "voice.m4a");
      };
      r.start();
      rec.current = r;
      setSeconds(0);
      setRecording(true);
    } catch {
      toast.error(t("voice.mic_denied"));
    }
  };
  const stop = () => { rec.current?.stop(); setRecording(false); };

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center">
      <p className="max-w-sm text-sm text-muted-foreground">{t("voice.hint")}</p>
      {busy ? (
        <div className="flex items-center gap-2 text-sm"><Spinner /> {t("voice.processing")}</div>
      ) : (
        <div className="flex flex-wrap justify-center gap-3">
          {recording ? (
            <Button variant="destructive" size="lg" onClick={stop}><Square /> {t("voice.stop")} · {seconds}s</Button>
          ) : (
            <Button size="lg" onClick={() => void start()}><Mic /> {t("voice.record")}</Button>
          )}
          <Button variant="outline" size="lg" disabled={recording} onClick={() => fileRef.current?.click()}><Upload /> {t("voice.upload")}</Button>
          <input ref={fileRef} type="file" accept="audio/*" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void process(f, f.name); e.target.value = ""; }} />
        </div>
      )}
    </div>
  );
}
