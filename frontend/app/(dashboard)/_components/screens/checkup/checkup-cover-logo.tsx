"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ImageIcon, ImageUp, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  fetchCheckupCoverLogoUrl,
  removeCheckupCoverLogo,
  uploadCheckupCoverLogo,
  type CheckupReport,
} from "@/lib/checkup-reports";

const MAX_SIZE = 2 * 1024 * 1024;

/**
 * Rapor kapağındaki firma logosu: önizleme, yükleme, değiştirme ve kaldırma.
 * Logo bir kez yüklenir; o firmanın sonraki bütün raporlarının kapağına gelir.
 */
export function CheckupCoverLogo({
  checkupId,
  logo,
  canEdit,
  disabled,
  onChange,
  onError,
}: {
  checkupId: number;
  logo: CheckupReport["coverLogo"];
  canEdit: boolean;
  /** Raporla ilgili başka bir işlem sürerken */
  disabled?: boolean;
  onChange: (report: CheckupReport, message: string) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  // Logo değiştikçe (updatedAt) önizlemeyi yeniden al
  const version = logo?.updatedAt ?? null;
  useEffect(() => {
    if (!version) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPreview(null);
      return;
    }
    let url: string | null = null;
    let cancelled = false;
    fetchCheckupCoverLogoUrl(checkupId)
      .then((next) => {
        if (cancelled) URL.revokeObjectURL(next);
        else {
          url = next;
          setPreview(next);
        }
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [checkupId, version]);

  async function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // aynı dosya tekrar seçilebilsin
    if (!file) return;
    if (!/\.(png|jpe?g)$/i.test(file.name)) {
      onError("Logo PNG ya da JPG dosyası olmalı.");
      return;
    }
    if (file.size > MAX_SIZE) {
      onError("Logo 2 MB'tan büyük olamaz.");
      return;
    }
    setBusy("upload");
    try {
      const report = await uploadCheckupCoverLogo(checkupId, file);
      onChange(report, logo ? "Logo değiştirildi. Yeni indirilen raporların kapağında görünecek." : "Logo yüklendi. Bundan sonra indirilen raporların kapağında görünecek.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Logo yüklenemedi.");
    } finally {
      setBusy(null);
    }
  }

  async function handleRemove() {
    setBusy("remove");
    try {
      onChange(await removeCheckupCoverLogo(checkupId), "Logo kaldırıldı. Rapor kapağı logosuz hazırlanacak.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Logo kaldırılamadı.");
    } finally {
      setBusy(null);
    }
  }

  const isBusy = busy !== null || Boolean(disabled);

  return (
    <section
      aria-label="Kapak logosu"
      className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-3 md:p-4"
    >
      <div className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-white p-2">
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="Firma logosu" className="max-h-full max-w-full object-contain" />
        ) : (
          <ImageIcon className="size-7 text-muted-foreground" aria-hidden />
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h3 className="text-sm font-semibold">Kapak logosu</h3>
        <p className="text-xs text-muted-foreground">
          {logo
            ? "Firmanın logosu raporun kapağında görünür."
            : "Logo yüklenmedi; rapor kapağı logosuz hazırlanır. Word'ü indirmeden önce yüklemeniz önerilir."}{" "}
          PNG ya da JPG, en fazla 2 MB.
        </p>
      </div>

      {canEdit && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant={logo ? "outline" : "default"}
            size="sm"
            disabled={isBusy}
            onClick={() => input.current?.click()}
            className="h-9 gap-1.5"
          >
            <ImageUp aria-hidden />
            {busy === "upload" ? "Yükleniyor..." : logo ? "Değiştir" : "Logo yükle"}
          </Button>
          {logo && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleRemove()}
              className="h-9 gap-1.5"
            >
              <Trash2 aria-hidden />
              {busy === "remove" ? "Kaldırılıyor..." : "Kaldır"}
            </Button>
          )}
          <input
            ref={input}
            type="file"
            accept=".png,.jpg,.jpeg,image/png,image/jpeg"
            className="hidden"
            onChange={(event) => void handleFile(event)}
          />
        </div>
      )}
    </section>
  );
}
