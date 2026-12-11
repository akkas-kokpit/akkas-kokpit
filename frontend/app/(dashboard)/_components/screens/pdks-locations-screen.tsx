"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CircleAlert,
  Crosshair,
  Download,
  ExternalLink,
  Info,
  LoaderCircle,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createPdksLocation,
  deletePdksLocation,
  fetchPdksLocations,
  importPdksEnvOffices,
  updatePdksLocation,
  type PdksArea,
  type PdksLocation,
  type PdksLocationsResponse,
} from "@/lib/pdks-locations";
import { cn } from "@/lib/utils";

function mapsUrl(location: { latitude: number; longitude: number }) {
  return `https://www.google.com/maps?q=${location.latitude},${location.longitude}`;
}

function coords(area: PdksArea) {
  return `${area.latitude.toFixed(6)}, ${area.longitude.toFixed(6)} · ${area.radiusMeters} m`;
}

/* ---------- Ekran ---------- */

/**
 * Hesap Yönetimi > QR Lokasyonları. QR kodları sabittir (asılı QR'lar değişmez);
 * burada QR'ın geçerli olduğu konumlar yönetilir. QR okutan kişi aktif
 * lokasyonlardan birinin yarıçapı içinde olmalıdır. Hiç aktif lokasyon yoksa
 * sunucu ayarındaki ofis konumları geçerlidir.
 */
export function PdksLocationsScreen() {
  const [data, setData] = useState<PdksLocationsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PdksLocation | "new" | null>(null);
  const { toasts, showToast, dismissToast } = useToasts();

  const load = useCallback(async () => {
    try {
      setData(await fetchPdksLocations());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lokasyonlar yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      await load();
      showToast({ kind: "success", title: success });
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
    }
  }

  function confirmDelete(location: PdksLocation) {
    const last = (data?.locations.filter((l) => l.isActive && l.id !== location.id).length ?? 0) === 0;
    showToast({
      kind: "confirm",
      danger: true,
      title: `${location.name} silinsin mi?`,
      description: last
        ? "Bu son aktif lokasyon. Silinirse QR yalnızca sunucu ayarındaki ofis konumlarında geçerli olur."
        : "Bu konumda QR okutma artık kabul edilmez. Geçici durdurmak için pasife almayı tercih edin.",
      actionLabel: "Sil",
      onAction: () => void run(() => deletePdksLocation(location.id), "Lokasyon silindi."),
    });
  }

  const locations = data?.locations ?? [];
  const existingNames = new Set(locations.map((l) => l.name));
  const importable = (data?.envOffices ?? []).filter((office) => !existingNames.has(office.name));

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold tracking-tight sm:text-lg">QR Lokasyonları</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            QR kodları sabittir, asılı QR&apos;lar değişmez. QR okutan kişi aşağıdaki aktif lokasyonlardan
            birinin yarıçapı içindeyse giriş/çıkış kabul edilir.
          </p>
        </div>
        {editing !== "new" && (
          <Button type="button" onClick={() => setEditing("new")} className="h-8 gap-1.5">
            <Plus className="size-4" aria-hidden /> Yeni lokasyon
          </Button>
        )}
      </header>

      {data?.source === "ENV" && (
        <div className="flex flex-wrap items-start gap-2 rounded-xl border border-sky-300 bg-sky-500/10 px-3 py-2.5 text-sm dark:border-sky-800">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-600" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Şu an sunucu ayarındaki konumlar geçerli.</p>
            <p className="text-xs text-muted-foreground">
              Bu sayfada aktif lokasyon olmadığı için QR, sunucu ayarındaki (.env) ofis konumlarında çalışıyor.
              İlk aktif lokasyonu eklediğiniz anda bu sayfadaki liste geçerli olur.
            </p>
            {importable.length > 0 && (
              <ul className="mt-1.5 flex flex-col gap-0.5 text-xs">
                {importable.map((office) => (
                  <li key={office.name} className="tabular-nums">
                    <span className="font-medium">{office.name}</span> · {coords(office)} ·{" "}
                    <a href={mapsUrl(office)} target="_blank" rel="noreferrer" className="text-teal-700 hover:underline dark:text-teal-300">
                      haritada gör
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {importable.length > 0 && (
            <Button
              type="button"
              size="sm"
              className="h-8 gap-1.5"
              onClick={() => void run(importPdksEnvOffices, `${importable.length} konum listeye aktarıldı.`)}
            >
              <Download className="size-4" aria-hidden /> Listeye aktar
            </Button>
          )}
        </div>
      )}

      {editing === "new" && (
        <LocationForm
          onCancel={() => setEditing(null)}
          onSave={async (input) => {
            await createPdksLocation(input);
            await load();
            setEditing(null);
            showToast({ kind: "success", title: "Lokasyon eklendi." });
          }}
        />
      )}

      {error ? (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden /> {error}
        </p>
      ) : !data ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" aria-hidden /> Yükleniyor…
        </p>
      ) : locations.length === 0 && editing !== "new" ? (
        <div className="rounded-xl border border-dashed border-border bg-card px-4 py-10 text-center text-sm text-muted-foreground">
          Henüz lokasyon yok. &quot;Yeni lokasyon&quot; ile ofis, depo ya da şube ekleyin.
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {locations.map((location) =>
            editing !== "new" && editing?.id === location.id ? (
              <li key={location.id} className="p-2">
                <LocationForm
                  location={location}
                  onCancel={() => setEditing(null)}
                  onSave={async (input) => {
                    await updatePdksLocation(location.id, input);
                    await load();
                    setEditing(null);
                    showToast({ kind: "success", title: "Lokasyon güncellendi." });
                  }}
                />
              </li>
            ) : (
              <li
                key={location.id}
                className={cn("flex flex-wrap items-center justify-between gap-2 px-3 py-2.5", !location.isActive && "opacity-60")}
              >
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-semibold">
                    <MapPin className="size-4 shrink-0 text-teal-600" aria-hidden />
                    <span className="truncate">{location.name}</span>
                    <span className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] font-bold uppercase",
                      location.isActive ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground",
                    )}>
                      {location.isActive ? "Aktif" : "Pasif"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {coords(location)} yarıçap ·{" "}
                    <a href={mapsUrl(location)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-teal-700 hover:underline dark:text-teal-300">
                      Haritada gör <ExternalLink className="size-3" aria-hidden />
                    </a>
                  </p>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button type="button" variant="outline" size="sm" onClick={() => setEditing(location)} className="h-7 gap-1 px-2 text-xs">
                    <Pencil className="size-3.5" aria-hidden /> Düzenle
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => void run(
                      () => updatePdksLocation(location.id, { isActive: !location.isActive }),
                      location.isActive ? "Lokasyon pasife alındı." : "Lokasyon aktif edildi.",
                    )}
                  >
                    {location.isActive ? "Pasife al" : "Aktif et"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => confirmDelete(location)}
                    className="h-7 gap-1 px-2 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                  >
                    <Trash2 className="size-3.5" aria-hidden /> Sil
                  </Button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      <Toaster toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

/* ---------- Form ---------- */

function LocationForm({ location, onSave, onCancel }: {
  location?: PdksLocation;
  onSave: (input: { name: string; latitude: number; longitude: number; radiusMeters: number }) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(location?.name ?? "");
  const [latitude, setLatitude] = useState(location ? String(location.latitude) : "");
  const [longitude, setLongitude] = useState(location ? String(location.longitude) : "");
  const [radius, setRadius] = useState(location ? String(location.radiusMeters) : "100");
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function fillMyLocation() {
    if (!navigator.geolocation) {
      setError("Bu tarayıcı konum vermiyor.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLatitude(position.coords.latitude.toFixed(6));
        setLongitude(position.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setError("Konum alınamadı. Tarayıcıda konum iznini açıp tekrar deneyin.");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  /** "41.0, 29.0" gibi Google Haritalar'dan kopyalanan çifti iki alana böler */
  function pasteCoordinates(value: string) {
    const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*[,;\s]\s*(-?\d+(?:[.,]\d+)?)\s*$/.exec(value);
    if (!match) return false;
    setLatitude(match[1].replace(",", "."));
    setLongitude(match[2].replace(",", "."));
    return true;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const lat = Number(latitude.replace(",", "."));
    const lng = Number(longitude.replace(",", "."));
    const r = Number(radius);
    if (!name.trim()) return setError("Lokasyon adını yazın.");
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !latitude.trim()) return setError("Enlem geçersiz.");
    if (!Number.isFinite(lng) || Math.abs(lng) > 180 || !longitude.trim()) return setError("Boylam geçersiz.");
    if (!Number.isInteger(r) || r < 20 || r > 5000) return setError("Yarıçap 20–5000 metre arasında olmalı.");
    setSaving(true);
    setError(null);
    try {
      await onSave({ name: name.trim(), latitude: lat, longitude: lng, radiusMeters: r });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kaydedilemedi.");
      setSaving(false);
    }
  }

  const hasPoint = Number.isFinite(Number(latitude.replace(",", "."))) && latitude.trim() &&
    Number.isFinite(Number(longitude.replace(",", "."))) && longitude.trim();

  return (
    <form onSubmit={submit} className="rounded-xl border border-teal-300 bg-card p-3 shadow-sm dark:border-teal-800">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="text-sm font-semibold">{location ? `${location.name} · düzenle` : "Yeni lokasyon"}</h2>
        <Button type="button" variant="ghost" size="icon" aria-label="Kapat" onClick={onCancel} className="size-7">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-medium sm:col-span-2 lg:col-span-1">
          Lokasyon adı
          <Input value={name} maxLength={100} placeholder="Örn. Merkez ofis" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Enlem
          <Input
            value={latitude}
            inputMode="decimal"
            placeholder="41.012345"
            onChange={(e) => { if (!pasteCoordinates(e.target.value)) setLatitude(e.target.value); }}
          />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Boylam
          <Input value={longitude} inputMode="decimal" placeholder="29.012345" onChange={(e) => setLongitude(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium">
          Yarıçap (metre)
          <Input value={radius} inputMode="numeric" onChange={(e) => setRadius(e.target.value)} />
        </label>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Google Haritalar&apos;da yere sağ tıklayıp çıkan koordinatı Enlem alanına yapıştırabilirsiniz; iki alana kendisi bölünür.
        Yarıçap, QR okutan kişinin bu noktaya en fazla ne kadar uzakta olabileceğidir (bina büyüklüğüne göre 50–150 m önerilir).
      </p>
      {error && <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="outline" size="sm" onClick={fillMyLocation} disabled={locating} className="h-8 gap-1.5">
            {locating ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Crosshair className="size-4" aria-hidden />}
            Bulunduğum konumu kullan
          </Button>
          {hasPoint && (
            <a
              href={mapsUrl({ latitude: Number(latitude.replace(",", ".")), longitude: Number(longitude.replace(",", ".")) })}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-teal-700 hover:underline dark:text-teal-300"
            >
              Haritada kontrol et <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
        </div>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" onClick={onCancel} className="h-8">Vazgeç</Button>
          <Button type="submit" disabled={saving} className="h-8">
            {saving && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
            {location ? "Kaydet" : "Ekle"}
          </Button>
        </div>
      </div>
    </form>
  );
}
