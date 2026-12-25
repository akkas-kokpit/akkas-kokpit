"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CircleAlert, Download, Plus, Upload } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { SidePanel } from "@/components/side-panel";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { getFieldErrors } from "@/lib/api";
import {
  createOfferArea,
  createOfferType,
  downloadOfferTemplate,
  fetchOfferAreas,
  formatDateTime,
  notifyOffersChanged,
  PRICE_UNIT_LABELS,
  TEMPLATE_KIND_LABELS,
  updateOfferArea,
  updateOfferType,
  uploadOfferTemplate,
  type OfferAreaAdmin,
  type OfferAreasResponse,
  type OfferPriceUnit,
  type OfferTemplateKind,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { hasPermission } from "@/app/(dashboard)/_lib/permissions";
import { ErrorNote, Field, fieldClass } from "./offers/offer-ui";

/**
 * Teklif alanları (yönetim): alanlar, teklif numarası ayarları, teklif türleri
 * ve Word şablonları. Yeni şablon yüklenince eski teklifler eski şablonla kalır.
 */
export function OfferAreasScreen() {
  const user = useSessionUser();
  const allowed = hasPermission(user, "offers:manage-areas");
  const { toasts, showToast, dismissToast } = useToasts();

  const [data, setData] = useState<OfferAreasResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [showNewArea, setShowNewArea] = useState(false);

  useEffect(() => {
    if (!allowed) return;
    fetchOfferAreas()
      .then((result) => {
        setData(result);
        setSelectedId(result.areas[0]?.id ?? null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Teklif alanları yüklenemedi."));
  }, [allowed]);

  function applied(result: OfferAreasResponse, message: string) {
    setData(result);
    notifyOffersChanged();
    showToast({ kind: "success", title: message });
  }

  if (!allowed) {
    return (
      <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
        Bu sayfa için “Teklif alanlarını ve şablonlarını yönet” yetkisi gerekiyor.
      </div>
    );
  }

  const area = data?.areas.find((item) => item.id === selectedId) ?? null;

  return (
    <div className="flex flex-col gap-6">
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {showNewArea && (
        <NewAreaPanel
          onClose={() => setShowNewArea(false)}
          onCreated={(result, name) => {
            setShowNewArea(false);
            applied(result, `${name} alanı eklendi.`);
            setSelectedId(result.areas.find((item) => item.name === name)?.id ?? null);
          }}
        />
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-1">
          <Link
            href="/teklifler"
            className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Teklifler
          </Link>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Teklif alanları</h1>
          <p className="text-sm text-muted-foreground">
            Alanları, teklif türlerini ve Word şablonlarını buradan yönetin.
          </p>
        </div>
        <Button className="h-10 px-4 font-semibold" onClick={() => setShowNewArea(true)}>
          <Plus aria-hidden />
          Yeni alan
        </Button>
      </header>

      {error && <ErrorNote>{error}</ErrorNote>}

      {!data ? (
        !error && (
          <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
            Yükleniyor…
          </div>
        )
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <nav aria-label="Alanlar" className="flex flex-col gap-1 rounded-2xl border border-border bg-card p-2">
            {data.areas.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.id === selectedId}
                onClick={() => setSelectedId(item.id)}
                className={cn(
                  "flex min-h-11 items-center justify-between gap-2 rounded-lg px-3 text-left text-sm",
                  item.id === selectedId ? "bg-primary/10 font-semibold" : "hover:bg-secondary/60",
                  !item.isActive && "text-muted-foreground",
                )}
              >
                <span className="truncate">{item.name}</span>
                <span className="shrink-0 text-xs font-normal text-muted-foreground">
                  {item.isActive ? `${item.types.length} tür` : "Kapalı"}
                </span>
              </button>
            ))}
            <p className="border-t border-border px-3 pt-3 pb-1 text-xs leading-relaxed text-muted-foreground">
              Diğer alanlar (Marka, Patent, ISO…) şablonları geldikçe “Yeni alan” ile eklenir.
            </p>
          </nav>

          {area && (
            <div className="flex flex-col gap-6">
              <AreaSettings key={area.id} area={area} onSaved={(result) => applied(result, "Alan ayarları kaydedildi.")} />
              <AreaTypes area={area} onChanged={applied} onError={(message) => showToast({ kind: "error", title: message })} />
              <TagReference tags={data.tags} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Alan ayarları ---------- */

function AreaSettings({
  area,
  onSaved,
}: {
  area: OfferAreaAdmin;
  onSaved: (result: OfferAreasResponse) => void;
}) {
  const [name, setName] = useState(area.name);
  const [code, setCode] = useState(area.code);
  const [startNumber, setStartNumber] = useState(String(area.startNumber));
  const [isActive, setIsActive] = useState(area.isActive);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const dirty =
    name !== area.name ||
    code !== area.code ||
    startNumber !== String(area.startNumber) ||
    isActive !== area.isActive;

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    setError(null);
    setIsSaving(true);
    try {
      onSaved(
        await updateOfferArea(area.id, {
          name: name.trim(),
          code: code.trim(),
          startNumber: Number(startNumber),
          isActive,
        }),
      );
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{area.name} · Alan ayarları</h2>
        <span className="text-sm text-muted-foreground">
          Sıradaki teklif no: <span className="font-mono font-semibold text-foreground">{area.nextNumber}</span>
        </span>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="area-name" label="Alan adı" required error={errors["name"]}>
          <input id="area-name" value={name} onChange={(e) => setName(e.target.value)} className={cn(fieldClass, "h-10 border-input")} />
        </Field>
        <Field id="area-code" label="Teklif no kodu" required error={errors["code"]} hint={`Yıl + kod + sıra: ${new Date().getFullYear()}${code || "KOD"}${startNumber || "10000"}`}>
          <input
            id="area-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toLocaleUpperCase("tr-TR"))}
            className={cn(fieldClass, "h-10 border-input font-mono")}
          />
        </Field>
        <Field
          id="area-start"
          label="Başlangıç numarası"
          required
          error={errors["startNumber"]}
          hint="Yeni yılda sıra sıfırlanmaz, kaldığı yerden devam eder."
        >
          <input
            id="area-start"
            inputMode="numeric"
            value={startNumber}
            onChange={(e) => setStartNumber(e.target.value.replace(/\D/g, ""))}
            className={cn(fieldClass, "h-10 border-input")}
          />
        </Field>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex min-h-9 items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="size-4 accent-primary"
          />
          Yeni tekliflerde seçilebilsin
        </label>
        <Button type="submit" className="h-10 px-4" disabled={!dirty || isSaving}>
          {isSaving ? "Kaydediliyor…" : "Kaydet"}
        </Button>
      </div>
    </form>
  );
}

/* ---------- Teklif türleri ve şablonlar ---------- */

function AreaTypes({
  area,
  onChanged,
  onError,
}: {
  area: OfferAreaAdmin;
  onChanged: (result: OfferAreasResponse, message: string) => void;
  onError: (message: string) => void;
}) {
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState<OfferPriceUnit>("ONE_TIME");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadTarget, setUploadTarget] = useState<{
    typeId: number;
    kind: OfferTemplateKind;
    label?: string;
  } | null>(null);
  /** Yeni ek belge adı (tür başına) */
  const [extraNames, setExtraNames] = useState<Record<number, string>>({});
  const [uploading, setUploading] = useState<string | null>(null);

  async function addType(event: React.FormEvent) {
    event.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    setAddError(null);
    try {
      onChanged(await createOfferType(area.id, { name: newName.trim(), priceUnit: newUnit }), "Teklif türü eklendi. Şimdi şablonunu yükleyin.");
      setNewName("");
    } catch (err) {
      setAddError(err instanceof Error ? err.message : "Eklenemedi.");
    } finally {
      setAdding(false);
    }
  }

  async function upload(file: File) {
    if (!uploadTarget) return;
    const key = `${uploadTarget.typeId}-${uploadTarget.kind}-${uploadTarget.label ?? ""}`;
    setUploading(key);
    try {
      onChanged(
        await uploadOfferTemplate(uploadTarget.typeId, uploadTarget.kind, file, uploadTarget.label),
        uploadTarget.kind === "EXTRA"
          ? `${uploadTarget.label} yüklendi.`
          : `${TEMPLATE_KIND_LABELS[uploadTarget.kind]} yüklendi. Yeni teklifler bu şablonla hazırlanır.`,
      );
      if (uploadTarget.kind === "EXTRA") setExtraNames((names) => ({ ...names, [uploadTarget.typeId]: "" }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Şablon yüklenemedi.");
    } finally {
      setUploading(null);
      setUploadTarget(null);
    }
  }

  async function toggleType(typeId: number, isActive: boolean) {
    try {
      onChanged(await updateOfferType(typeId, { isActive }), isActive ? "Teklif türü açıldı." : "Teklif türü kapatıldı.");
    } catch (err) {
      onError(err instanceof Error ? err.message : "Kaydedilemedi.");
    }
  }

  return (
    <section aria-labelledby="types-title" className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6">
        <h2 id="types-title" className="text-base font-semibold">
          Teklif türleri ve şablonlar
        </h2>
      </div>

      <input
        ref={fileInput}
        type="file"
        accept=".docx"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void upload(file);
          else setUploadTarget(null);
        }}
      />

      {area.types.length === 0 ? (
        <p className="px-6 py-8 text-center text-sm text-muted-foreground">Bu alanda henüz teklif türü yok.</p>
      ) : (
        <ul className="divide-y divide-secondary">
          {area.types.map((type) => (
            <li key={type.id} className={cn("flex flex-col gap-3 px-5 py-4 sm:px-6", !type.isActive && "opacity-60")}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{type.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {PRICE_UNIT_LABELS[type.priceUnit]} fiyat · KDV hariç · {type.offerCount} teklif
                  </div>
                </div>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={type.isActive}
                    onChange={(e) => void toggleType(type.id, e.target.checked)}
                    className="size-4 accent-primary"
                  />
                  Seçilebilir
                </label>
              </div>

              <div className="grid gap-2 md:grid-cols-3">
                {type.templates.map((template) => {
                  const key = `${type.id}-${template.kind}-`;
                  return (
                    <div key={template.kind} className="flex flex-col gap-1.5 rounded-xl border border-border bg-secondary/30 p-3">
                      <span className="text-xs font-medium text-muted-foreground">
                        {template.kind === "OFFER"
                          ? TEMPLATE_KIND_LABELS.OFFER
                          : (template.label ?? TEMPLATE_KIND_LABELS[template.kind])}
                      </span>
                      {template.current ? (
                        <button
                          type="button"
                          onClick={() => void downloadOfferTemplate(template.current!.id).catch((err) => onError(err.message))}
                          className="inline-flex items-center gap-1.5 text-left text-sm font-medium text-primary hover:underline"
                          title={`${template.current.uploadedBy ?? "Hazır şablon"} · ${formatDateTime(template.current.uploadedAt)}`}
                        >
                          <Download className="size-3.5 shrink-0" aria-hidden />
                          <span className="truncate">{template.current.fileName}</span>
                        </button>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          {template.kind === "OFFER" ? "Yüklenmedi · teklif hazırlanamaz" : "Yok"}
                        </span>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 w-fit"
                        disabled={uploading !== null}
                        onClick={() => {
                          setUploadTarget({ typeId: type.id, kind: template.kind });
                          fileInput.current?.click();
                        }}
                      >
                        <Upload aria-hidden />
                        {uploading === key ? "Yükleniyor…" : template.current ? "Yenisini yükle" : "Yükle"}
                      </Button>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 rounded-xl border border-dashed border-border p-3">
                <span className="text-xs font-medium text-muted-foreground">
                  Ek belgeler · teklif sayfasından firma adı dolu iner (ör. Mail Order formu)
                </span>
                {type.extras.map((extra) => {
                  const key = `${type.id}-EXTRA-${extra.label}`;
                  return (
                    <div key={extra.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <button
                        type="button"
                        onClick={() => void downloadOfferTemplate(extra.id).catch((err) => onError(err.message))}
                        className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
                        title={extra.fileName}
                      >
                        <Download className="size-3.5 shrink-0" aria-hidden />
                        {extra.label}
                      </button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8"
                        disabled={uploading !== null}
                        onClick={() => {
                          setUploadTarget({ typeId: type.id, kind: "EXTRA", label: extra.label });
                          fileInput.current?.click();
                        }}
                      >
                        <Upload aria-hidden />
                        {uploading === key ? "Yükleniyor…" : "Yenisini yükle"}
                      </Button>
                    </div>
                  );
                })}
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={`extra-name-${type.id}`} className="sr-only">
                    Yeni ek belgenin adı
                  </label>
                  <input
                    id={`extra-name-${type.id}`}
                    value={extraNames[type.id] ?? ""}
                    onChange={(e) => setExtraNames((names) => ({ ...names, [type.id]: e.target.value }))}
                    placeholder="Yeni ek belge adı"
                    className={cn(fieldClass, "h-8 w-56 border-input")}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8"
                    disabled={uploading !== null || !(extraNames[type.id] ?? "").trim()}
                    onClick={() => {
                      setUploadTarget({ typeId: type.id, kind: "EXTRA", label: (extraNames[type.id] ?? "").trim() });
                      fileInput.current?.click();
                    }}
                  >
                    <Plus aria-hidden />
                    Ek belge yükle
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={addType} className="flex flex-col gap-2 border-t border-border bg-secondary/20 px-5 py-4 sm:px-6">
        {addError && <ErrorNote>{addError}</ErrorNote>}
        <div className="flex flex-wrap items-end gap-2">
          <Field id="type-name" label="Yeni teklif türü">
            <input
              id="type-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="ör. ISO 9001"
              className={cn(fieldClass, "h-10 w-64 border-input")}
            />
          </Field>
          <Field id="type-unit" label="Fiyat">
            <select
              id="type-unit"
              value={newUnit}
              onChange={(e) => setNewUnit(e.target.value as OfferPriceUnit)}
              className={cn(fieldClass, "h-10 border-input")}
            >
              <option value="ONE_TIME">Tek seferlik</option>
              <option value="MONTHLY">Aylık</option>
            </select>
          </Field>
          <Button type="submit" variant="outline" className="h-10 px-4" disabled={adding || !newName.trim()}>
            <Plus aria-hidden />
            Ekle
          </Button>
        </div>
      </form>
    </section>
  );
}

/* ---------- Şablon etiketleri ---------- */

function TagReference({ tags }: { tags: OfferAreasResponse["tags"] }) {
  return (
    <section aria-labelledby="tags-title" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 sm:p-6">
      <h2 id="tags-title" className="text-base font-semibold">
        Şablonda kullanılabilecek alanlar
      </h2>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Word şablonunda bu işaretlerin yazdığı yerler teklif oluşturulurken otomatik doldurulur. İşareti
        süslü parantezle birlikte, aynen yazın. Teklif şablonunda en az {"{musteri_unvani}"} ve {"{fiyat}"}, sözleşme
        şablonunda ayrıca {"{musteri_adresi}"} bulunmalı.
      </p>
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
        {tags.map((tag) => (
          <div key={tag.tag} className="flex items-center justify-between gap-3 rounded-lg bg-secondary/40 px-3 py-2 text-sm">
            <code className="font-mono text-primary">{`{${tag.tag}}`}</code>
            <span className="truncate text-xs text-muted-foreground" title={tag.example}>
              {tag.label}
              {tag.contractOnly ? " (sözleşme)" : ""}
            </span>
          </div>
        ))}
      </div>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        Yeni şablon yüklenince eski şablon silinmez; daha önce hazırlanan teklifler oluşturuldukları haliyle kalır.
      </p>
    </section>
  );
}

/* ---------- Yeni alan ---------- */

function NewAreaPanel({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (result: OfferAreasResponse, name: string) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [startNumber, setStartNumber] = useState("10000");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    setError(null);
    setIsSaving(true);
    try {
      onCreated(await createOfferArea({ name: name.trim(), code: code.trim(), startNumber: Number(startNumber) }), name.trim());
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(err instanceof Error ? err.message : "Alan eklenemedi.");
    } finally {
      setIsSaving(false);
    }
  }

  const year = new Date().getFullYear();

  return (
    <SidePanel zoom={0.75} label="Yeni alan" onClose={onClose}>
      <form onSubmit={submit} noValidate className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">Yeni alan</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Alanı ekledikten sonra teklif türlerini ve Word şablonlarını yükleyin.
          </p>
        </div>
        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}
          <Field id="new-area-name" label="Alan adı" required error={errors["name"]}>
            <input id="new-area-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ör. OSGB" className={cn(fieldClass, "h-10 border-input")} />
          </Field>
          <Field
            id="new-area-code"
            label="Teklif no kodu"
            required
            error={errors["code"]}
            hint={`Teklif no: ${year}${code || "KOD"}${startNumber || "10000"}`}
          >
            <input
              id="new-area-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toLocaleUpperCase("tr-TR").replace(/[^0-9A-ZÇĞİÖŞÜ]/g, ""))}
              placeholder="ör. OSG"
              className={cn(fieldClass, "h-10 border-input font-mono")}
            />
          </Field>
          <Field id="new-area-start" label="Başlangıç numarası" required error={errors["startNumber"]}>
            <input
              id="new-area-start"
              inputMode="numeric"
              value={startNumber}
              onChange={(e) => setStartNumber(e.target.value.replace(/\D/g, ""))}
              className={cn(fieldClass, "h-10 border-input")}
            />
          </Field>
        </div>
        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" className="h-10 px-5 font-semibold" disabled={isSaving || !name.trim() || !code || !startNumber}>
            {isSaving ? "Ekleniyor…" : "Alanı ekle"}
          </Button>
        </div>
      </form>
    </SidePanel>
  );
}
