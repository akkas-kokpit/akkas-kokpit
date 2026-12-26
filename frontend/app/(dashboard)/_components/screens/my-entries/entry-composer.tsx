"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { BusFront, CarFront, CircleAlert, UserRound } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  createEntry,
  TRANSPORT_LABELS,
  type DailyEntry,
  type TransportMode,
} from "@/lib/daily-entries";
import {
  ENTRY_PHOTO_MAX_COUNT,
  shrinkPhoto,
  uploadEntryPhoto,
} from "@/lib/entry-photos";
import { cn } from "@/lib/utils";

import { PhotoPickerButtons, PhotoThumb } from "../../entry-photos";

const MAX_LENGTH = 2000;

const MODES: { value: TransportMode; icon: typeof UserRound }[] = [
  { value: "COMPANY_VEHICLE", icon: CarFront },
  { value: "PERSONAL_VEHICLE", icon: UserRound },
  { value: "PUBLIC_TRANSPORT", icon: BusFront },
];

/** Seçilmiş ama henüz gönderilmemiş fotoğraf */
type PendingPhoto = { file: File; url: string };

interface EntryComposerProps {
  date: string;
  today: string;
  /** O gün atanmış şirket aracının plakası; yoksa "Şirket aracı" seçilemez */
  companyPlate: string | null;
  /** Günün önceki kaydındaki ulaşım (yoksa atanmış araç varsa şirket aracı) */
  initialMode?: TransportMode;
  /** Şahsi araçta önerilen plaka: günün önceki kaydı ya da profil */
  initialPlate: string;
  onCreated: (entry: DailyEntry) => void | Promise<void>;
}

export function EntryComposer({
  date,
  companyPlate,
  initialMode,
  initialPlate,
  onCreated,
}: EntryComposerProps) {
  const hasCompanyVehicle = companyPlate !== null;
  const [mode, setMode] = useState<TransportMode | null>(
    initialMode ?? (hasCompanyVehicle ? "COMPANY_VEHICLE" : null),
  );
  const [plate, setPlate] = useState(initialPlate);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [isPreparing, setIsPreparing] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const photosRef = useRef<PendingPhoto[]>([]);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  // Ekrandan çıkınca önizlemeler bellekte kalmasın
  useEffect(
    () => () =>
      photosRef.current.forEach((photo) => URL.revokeObjectURL(photo.url)),
    [],
  );

  const trimmed = text.trim();
  const isTooLong = text.length > MAX_LENGTH;
  const transportReady =
    (mode === "COMPANY_VEHICLE" && hasCompanyVehicle) ||
    mode === "PUBLIC_TRANSPORT" ||
    (mode === "PERSONAL_VEHICLE" && plate.trim().length > 0);
  const canSubmit =
    trimmed.length > 0 && !isTooLong && transportReady && !isSubmitting && !isPreparing;
  // Toplu taşımada fotoğrafı çekilecek bir araç yok
  const canAddPhotos = mode !== null && mode !== "PUBLIC_TRANSPORT";

  async function addPhotos(files: File[]) {
    const room = ENTRY_PHOTO_MAX_COUNT - photos.length;
    setError(
      files.length > room
        ? `Bir kayda en fazla ${ENTRY_PHOTO_MAX_COUNT} fotoğraf eklenebilir.`
        : null,
    );
    setIsPreparing(true);

    try {
      for (const file of files.slice(0, room)) {
        const small = await shrinkPhoto(file);
        const photo = { file: small, url: URL.createObjectURL(small) };
        setPhotos((current) => [...current, photo]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Fotoğraf eklenemedi.");
    } finally {
      setIsPreparing(false);
    }
  }

  function removePhoto(photo: PendingPhoto) {
    URL.revokeObjectURL(photo.url);
    setPhotos((current) => current.filter((item) => item !== photo));
  }

  async function submit() {
    if (!canSubmit) return;

    setError(null);
    setIsSubmitting(true);

    try {
      const entry = await createEntry({
        entryDate: date,
        description: trimmed,
        ...(mode
          ? {
            transportMode: mode,
            personalPlate:
              mode === "PERSONAL_VEHICLE" ? plate.trim() : null,
          }
          : {}),
      });

      // Kayıt oluştu: fotoğraf gitmese de kayıt durur, tekrar kaydedilip çiftlenmez
      let failed = 0;
      let reason = "";
      for (const photo of canAddPhotos ? photos : []) {
        try {
          await uploadEntryPhoto(entry.id, photo.file);
        } catch (err) {
          failed += 1;
          reason = err instanceof Error ? err.message : "";
        }
      }

      photos.forEach((photo) => URL.revokeObjectURL(photo.url));
      setPhotos([]);
      setText("");
      if (failed > 0) {
        setError(
          `Kaydın eklendi ama ${failed} fotoğraf yüklenemedi. Aşağıdaki kayıttan yeniden ekleyebilirsin. ${reason}`.trim(),
        );
      }
      await onCreated(entry);
      textareaRef.current?.focus();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kayıt eklenemedi.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void submit();
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2.5 rounded-xl border border-border bg-card px-4 py-3.5 transition-colors focus-within:border-ring"
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium">
          Sahaya nasıl çıktın?
        </legend>
        <div className="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-2">
          {MODES.map(({ value, icon: Icon }) => {
            if (value === "COMPANY_VEHICLE" && !hasCompanyVehicle) {
              return (
                <div
                  key={value}
                  aria-disabled
                  className="flex min-h-11 flex-col items-center justify-center rounded-lg border border-dashed border-input px-2 py-1.5 text-center text-subtle"
                >
                  <span className="flex items-center gap-1.5 text-sm">
                    <Icon className="size-4" aria-hidden />
                    {TRANSPORT_LABELS[value]}
                  </span>
                  <span className="text-[11px]">Atanmış aracın yok</span>
                </div>
              );
            }

            const selected = mode === value;
            return (
              <label
                key={value}
                className={cn(
                  "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-lg border px-2 py-1.5 text-center text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/40",
                  selected
                    ? "border-2 border-primary bg-accent font-semibold"
                    : "border-input bg-background hover:bg-accent/60",
                )}
              >
                <input
                  type="radio"
                  name={`transport-${date}`}
                  value={value}
                  checked={selected}
                  onChange={() => setMode(value)}
                  className="sr-only"
                />
                <span className="flex items-center gap-1.5">
                  <Icon className="size-4" aria-hidden />
                  {TRANSPORT_LABELS[value]}
                </span>
                {value === "COMPANY_VEHICLE" && (
                  <span className="font-mono text-[11px] font-normal text-muted-foreground">
                    {companyPlate}
                  </span>
                )}
              </label>
            );
          })}
        </div>

        {hasCompanyVehicle && mode !== null && mode !== "COMPANY_VEHICLE" && (
          <p className="text-xs text-subtle">
            Atanan araç ({companyPlate}) bu kayda bağlanmaz; araç arızalı ya da
            serviste olabilir, yöneticin bunu genel bakışta görür.
          </p>
        )}

        {mode === "PERSONAL_VEHICLE" && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-background px-3 py-2">
            <label htmlFor="personal-plate" className="text-sm text-muted-foreground">
              Plaka
            </label>
            <input
              id="personal-plate"
              value={plate}
              onChange={(event) =>
                setPlate(event.target.value.toLocaleUpperCase("tr-TR"))
              }
              placeholder="34 ABC 123"
              maxLength={15}
              autoComplete="off"
              className="h-9 w-36 rounded-md border border-input bg-card px-2.5 font-mono text-sm tracking-wide outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
            />
            <span className="text-xs text-subtle">
              {initialPlate
                ? "Profilindeki plaka geldi; başka araçla gittiysen değiştir."
                : "İlk girdiğin plaka Profilim'e kaydedilir."}
            </span>
          </div>
        )}
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="entry-text" className="text-sm font-medium">
          Günün işi
        </label>
        <textarea
          id="entry-text"
          ref={textareaRef}
          rows={2}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Nereye gidiyorsun, ne iş yapıyorsun? Örneğin: Dudullu şantiyesi, ekipman kontrolü."
          aria-invalid={isTooLong}
          className="w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm leading-relaxed outline-none placeholder:text-subtle focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        />
      </div>

      {canAddPhotos && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <PhotoPickerButtons
              disabled={
                isSubmitting ||
                isPreparing ||
                photos.length >= ENTRY_PHOTO_MAX_COUNT
              }
              onPick={(files) => void addPhotos(files)}
            />
            <span className="text-xs text-subtle" aria-live="polite">
              {isPreparing
                ? "Fotoğraf hazırlanıyor..."
                : photos.length > 0
                  ? `${photos.length}/${ENTRY_PHOTO_MAX_COUNT} fotoğraf`
                  : "Aracın fotoğrafı (isteğe bağlı)"}
            </span>
          </div>
          {photos.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-1.5">
              {photos.map((photo, index) => (
                <PhotoThumb
                  key={photo.url}
                  src={photo.url}
                  label={`Eklenecek fotoğraf ${index + 1}`}
                  disabled={isSubmitting}
                  onRemove={() => removePhoto(photo)}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-muted px-3 py-2 text-xs leading-normal text-warning"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="hidden text-xs text-subtle sm:inline">
          Ctrl + Enter ile de kaydedebilirsin
        </span>
        <div className="ml-auto flex items-center gap-2.5">
          <span
            className={cn(
              "text-xs tabular-nums",
              isTooLong ? "text-warning" : "text-subtle",
            )}
          >
            {text.length}/{MAX_LENGTH}
          </span>
          <Button
            type="submit"
            size="sm"
            disabled={!canSubmit}
            className="h-8 px-4 text-sm font-semibold"
          >
            {isSubmitting ? "Kaydediliyor..." : "Kaydet"}
          </Button>
        </div>
      </div>
    </form>
  );
}