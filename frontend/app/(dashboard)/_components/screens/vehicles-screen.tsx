"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  CircleAlert,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
} from "lucide-react";

import { EmptyRow, RowAction, Th } from "@/components/data-table";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  fetchVehicles,
  fullName,
  updateVehicle,
  UNSET_USAGE_LABEL,
  USAGE_LABELS,
  type Vehicle,
  type VehicleLocation,
  type VehicleUsage,
} from "@/lib/vehicles";

import { PlateBadge } from "./assignments/plate-badge";
import { LOCATION_TONES } from "./vehicles/location-tones";
import { VehicleFormPanel } from "./vehicles/vehicle-form-panel";

type Panel = { mode: "create" } | { mode: "edit"; vehicleId: number } | null;
type UsageFilter = "all" | VehicleUsage | "UNSET";
type StatusFilter = "active" | "inactive";

type City = {
  id: number;
  name: string;
  plateCode: number;
};

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Pasif" },
];

// Türü belirlenmemişler en üstte, sonra değişkenler, sonra sabitler
function usageRank(usage: VehicleUsage | null) {
  if (usage === null) return 0;
  return usage === "POOL" ? 1 : 2;
}

function locationRank(location: Vehicle["location"]): number {
  switch (location) {
    case "EUROPE":
      return 0;
    case "ANATOLIA":
      return 1;
    case "OTHER":
      return 2;
    default:
      return 3;
  }
}

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

export function VehiclesScreen() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("active");
  const [usageFilter, setUsageFilter] = useState<UsageFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [citiesLoading, setCitiesLoading] = useState(true);
  const [citiesError, setCitiesError] = useState<string | null>(null);

  const { toasts, showToast, dismissToast } = useToasts();

  const load = useCallback(async () => {
    try {
      setVehicles(await fetchVehicles());
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Araçlar yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  // İl listesi (İstanbul hariç: İstanbul için Avrupa/Anadolu seçilir)
  useEffect(() => {
    let cancelled = false;

    async function loadCities() {
      try {
        const result = await apiFetch<{ cities: City[] }>("/cities");

        if (!cancelled) {
          setCities(
            result.cities
              .filter((item) => item.plateCode !== 34)
              .sort((a, b) => a.name.localeCompare(b.name, "tr")),
          );
        }
      } catch {
        if (!cancelled) {
          setCitiesError("İl listesi yüklenemedi.");
        }
      } finally {
        if (!cancelled) {
          setCitiesLoading(false);
        }
      }
    }

    void loadCities();

    return () => {
      cancelled = true;
    };
  }, []);

  const poolCount = vehicles.filter((v) => v.usageType === "POOL").length;
  const fixedCount = vehicles.filter((v) => v.usageType === "FIXED").length;
  const unsetCount = vehicles.filter((v) => v.usageType === null).length;

  // Tablo başlığındaki "Tür" menüsünün seçenekleri
  const usageOptions: { value: UsageFilter; label: string }[] = [
    { value: "all", label: "Tümü" },
    { value: "POOL", label: USAGE_LABELS.POOL },
    { value: "FIXED", label: USAGE_LABELS.FIXED },
    // Belirlenmemiş araç yoksa seçeneği gösterme
    ...(unsetCount > 0 || usageFilter === "UNSET"
      ? [
        {
          value: "UNSET" as const,
          label: `${UNSET_USAGE_LABEL} (${unsetCount})`,
        },
      ]
      : []),
  ];

  const rows = useMemo(() => {
    const query = toSearchText(search);

    return vehicles
      .filter((vehicle) => {
        if (statusFilter === "active" && !vehicle.isActive) return false;
        if (statusFilter === "inactive" && vehicle.isActive) return false;
        if (usageFilter === "UNSET" && vehicle.usageType !== null) return false;
        if (
          (usageFilter === "POOL" || usageFilter === "FIXED") &&
          vehicle.usageType !== usageFilter
        )
          return false;
        if (!query) return true;

        return [vehicle.plate, vehicle.brandModel].some((text) =>
          toSearchText(text).includes(query),
        );
      })
      .sort(
        (a, b) =>
          locationRank(a.location) - locationRank(b.location) ||
          Number(b.isActive) - Number(a.isActive) ||
          usageRank(a.usageType) - usageRank(b.usageType) ||
          a.plate.localeCompare(b.plate, "tr"),
      );
  }, [vehicles, search, statusFilter, usageFilter]);

  const selected =
    panel?.mode === "edit"
      ? vehicles.find((v) => v.id === panel.vehicleId)
      : undefined;

  async function handleDone(message: string) {
    showToast({ kind: "success", title: message });
    setPanel(null);
    await load();
  }

  async function handleToggleActive(vehicle: Vehicle) {
    if (pendingId !== null) return;

    setPendingId(vehicle.id);

    try {
      const updated = await updateVehicle(vehicle.id, {
        isActive: !vehicle.isActive,
      });

      setVehicles((list) =>
        list.map((item) => (item.id === updated.id ? updated : item)),
      );

      showToast({
        kind: "success",
        title: `${updated.plate} ${updated.isActive ? "aktif" : "pasif"
          } hale getirildi.`,
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Araç durumu değiştirilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPendingId(null);
    }
  }

  async function handleUsageChange(vehicle: Vehicle, usageType: VehicleUsage) {
    if (pendingId !== null || usageType === vehicle.usageType) return;

    setPendingId(vehicle.id);
    // İyimser güncelleme
    setVehicles((list) =>
      list.map((v) => (v.id === vehicle.id ? { ...v, usageType } : v)),
    );

    try {
      const updated = await updateVehicle(vehicle.id, { usageType });
      setVehicles((list) =>
        list.map((v) => (v.id === updated.id ? updated : v)),
      );
      showToast({
        kind: "success",
        title: `${vehicle.plate} artık ${USAGE_LABELS[usageType].toLocaleLowerCase("tr-TR")} araç.`,
      });
    } catch (err) {
      setVehicles((list) =>
        list.map((v) =>
          v.id === vehicle.id ? { ...v, usageType: vehicle.usageType } : v,
        ),
      );
      showToast({
        kind: "error",
        title: "Tür değiştirilemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPendingId(null);
    }
  }

  async function handleLocationChange(
    vehicle: Vehicle,
    location: VehicleLocation,
    city: string | null = null,
  ) {
    if (pendingId !== null) return;

    if (location === "OTHER") {
      if (!city || !cities.some((item) => item.name === city)) {
        showToast({
          kind: "error",
          title: "Geçerli bir il seçiniz.",
        });
        return;
      }
    }

    if (
      vehicle.location === location &&
      vehicle.city === (location === "OTHER" ? city : null)
    ) {
      return;
    }

    setPendingId(vehicle.id);

    try {
      const updated = await updateVehicle(vehicle.id, {
        location,
        city: location === "OTHER" ? city : null,
      });

      setVehicles((list) =>
        list.map((item) => (item.id === updated.id ? updated : item)),
      );

      showToast({
        kind: "success",
        title: `${vehicle.plate} konumu güncellendi.`,
      });
    } catch (err) {
      showToast({
        kind: "error",
        title: "Konum güncellenemedi.",
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="vehicle-compact-scale flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px] md:text-xl">Araçlar</h1>
          <p className="text-sm text-muted-foreground">
            {poolCount} değişken · {fixedCount} sabit
            {unsetCount > 0 && (
              <>
                {" · "}
                <button
                  type="button"
                  onClick={() => setUsageFilter("UNSET")}
                  className="font-medium text-ring underline-offset-2 hover:underline"
                >
                  {unsetCount} türü belirlenmemiş
                </button>
              </>
            )}
          </p>
        </div>
        <Button
          onClick={() => setPanel({ mode: "create" })}
          className="h-9 gap-2"
        >
          <Plus className="size-4" aria-hidden />
          Araç ekle
        </Button>
      </div>

      <Toaster toasts={toasts} onDismiss={dismissToast} />

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-5">
        {/* @container: kart/tablo seçimi pencereye değil, listenin gerçek genişliğine göre */}
        <section className="@container flex min-w-0 flex-[999_1_600px] flex-col gap-3">
          <div className="flex flex-col gap-2 @lg:flex-row @lg:flex-wrap">
            <div className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3 focus-within:border-ring @lg:min-w-[240px]">
              <Search className="size-4 text-subtle" aria-hidden />
              <label htmlFor="vehicle-search" className="sr-only">
                Plaka veya araç ara
              </label>
              <input
                id="vehicle-search"
                type="search"
                placeholder="Plaka veya araç ara"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
            </div>

            <div className="flex gap-2">
              <div
                role="group"
                aria-label="Duruma göre filtrele"
                className="flex flex-1 rounded-lg border border-border bg-popover p-1 @lg:flex-none"
              >
                {STATUS_FILTERS.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    aria-pressed={statusFilter === item.value}
                    onClick={() => setStatusFilter(item.value)}
                    className={cn(
                      "h-8 flex-1 rounded-md px-3 text-[13px] transition-colors @lg:flex-none",
                      statusFilter === item.value
                        ? "bg-primary font-medium text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {/* Tür filtresi: kart görünümünde tablo başlığı olmadığı için burada */}
              <label htmlFor="usage-filter-cards" className="sr-only">
                Türe göre filtrele
              </label>
              <select
                id="usage-filter-cards"
                value={usageFilter}
                onChange={(event) => setUsageFilter(event.target.value as UsageFilter)}
                className={cn(
                  "h-10 w-[130px] shrink-0 rounded-lg border px-2.5 text-[13px] @2xl:hidden",
                  usageFilter === "all"
                    ? "border-border bg-popover text-muted-foreground"
                    : "border-primary bg-primary font-medium text-primary-foreground",
                )}
              >
                {usageOptions.map((item) => (
                  <option
                    key={item.value}
                    value={item.value}
                    className="bg-popover text-foreground"
                  >
                    {item.value === "all" ? "Tüm türler" : item.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-card">
            {/* ============ Dar alan (telefon, tablet, panel açıkken): kart listesi ============ */}
            <ul className="divide-y divide-secondary @2xl:hidden">
              {isLoading ? (
                <li className="flex flex-col items-center px-4 py-10 text-center text-[13px] text-muted-foreground">
                  <Loader2 className="mb-2 size-5 animate-spin" aria-hidden />
                  Araçlar yükleniyor...
                </li>
              ) : rows.length === 0 ? (
                <li className="px-4 py-10 text-center text-[13px] text-muted-foreground">
                  {vehicles.length === 0
                    ? "Henüz araç eklenmedi."
                    : "Aramaya uygun araç bulunamadı."}
                </li>
              ) : (
                rows.map((vehicle) => (
                  <li
                    key={vehicle.id}
                    className={cn(
                      "flex flex-col gap-2 px-3 py-2.5",
                      selected?.id === vehicle.id && "bg-secondary",
                      !vehicle.isActive && "text-muted-foreground",
                    )}
                  >
                    {/* Plaka, model, şu anki kişi ve düzenle */}
                    <div className="flex items-center gap-2.5">
                      <Link
                        href={`/araclar/${vehicle.id}`}
                        aria-label={`${vehicle.plate} araç detayını aç`}
                        className="inline-flex shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                      >
                        <PlateBadge
                          plate={vehicle.plate}
                          className={cn(!vehicle.isActive && "opacity-50")}
                        />
                      </Link>
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span
                          className="truncate text-[13px] leading-5 text-muted-foreground"
                          title={vehicle.brandModel}
                        >
                          {vehicle.brandModel}
                        </span>
                        {vehicle.currentAssignment && (
                          <span className="truncate text-xs leading-4 text-subtle">
                            {fullName(vehicle.currentAssignment.user)}
                          </span>
                        )}
                      </div>
                      <RowAction
                        label="Bilgileri düzenle"
                        onClick={() =>
                          setPanel({ mode: "edit", vehicleId: vehicle.id })
                        }
                        active={selected?.id === vehicle.id}
                      >
                        <Pencil className="size-4" aria-hidden />
                      </RowAction>
                    </div>

                    {/* Tür ve durum */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <UsageSelect
                        vehicle={vehicle}
                        disabled={pendingId !== null}
                        onChange={(usageType) => void handleUsageChange(vehicle, usageType)}
                      />
                      <LocationPicker
                        vehicle={vehicle}
                        cities={cities}
                        citiesLoading={citiesLoading}
                        citiesError={citiesError}
                        pending={pendingId === vehicle.id}
                        disabled={pendingId !== null}
                        onSelect={(location, city) =>
                          void handleLocationChange(vehicle, location, city)
                        }
                      />
                      <ActiveSwitch
                        checked={vehicle.isActive}
                        pending={pendingId === vehicle.id}
                        disabled={pendingId !== null}
                        label={`${vehicle.plate} aktif`}
                        onChange={() => void handleToggleActive(vehicle)}
                      />
                    </div>
                  </li>
                ))
              )}
            </ul>

            {/* ============ Geniş alan: tablo ============ */}
            {/* Kaydırma bu kutunun içinde: başlık satırı üstte sabit kalır */}
            <div className="hidden max-h-[calc(100dvh-250px)] md:max-h-[calc(100dvh-272px)] min-h-[280px] overflow-auto @2xl:block">
              <table className="w-full table-fixed border-collapse text-[13px]">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    {/* Sütunlar kartın tamamına yayılır, içerikler ortalı; başlık kişiler tablosu kadar alçak (!py-1.5) */}
                    <Th className="w-[15%] !px-3 !py-1.5 text-center">Plaka</Th>
                    <Th className="w-[25%] !px-3 !py-1.5 text-center">Araç</Th>
                    <Th className="w-[16%] !px-3 !py-1.5 text-center">
                      {/* Türe göre filtre: başlığın kendisi açılır menü */}
                      <label htmlFor="usage-filter" className="sr-only">
                        Türe göre filtrele
                      </label>
                      {/* Görünen kısım: filtre yokken "Tür", seçiliyken seçimin adı.
                          Üstüne görünmez bir select yerleşir; menüde "Tümü" de var. */}
                      <span
                        className={cn(
                          "relative inline-flex h-5 max-w-full items-center gap-1 rounded-md border px-1.5 text-xs font-medium transition-colors",
                          "focus-within:ring-2 focus-within:ring-ring",
                          usageFilter === "all"
                            ? "border-transparent text-subtle hover:border-border hover:bg-popover"
                            : "border-primary bg-primary text-primary-foreground",
                        )}
                      >
                        <span className="truncate">
                          {usageFilter === "all"
                            ? "Tür"
                            : usageOptions.find((o) => o.value === usageFilter)
                              ?.label}
                        </span>
                        <ChevronDown
                          className="size-3.5 shrink-0"
                          aria-hidden
                        />
                        <select
                          id="usage-filter"
                          value={usageFilter}
                          onChange={(event) =>
                            setUsageFilter(event.target.value as UsageFilter)
                          }
                          className="absolute inset-0 cursor-pointer text-foreground opacity-0"
                        >
                          {usageOptions.map((item) => (
                            <option
                              key={item.value}
                              value={item.value}
                              className="bg-popover text-foreground"
                            >
                              {item.label}
                            </option>
                          ))}
                        </select>
                      </span>
                    </Th>
                    <Th className="w-[20%] !px-3 !py-1.5 text-center">Konum</Th>
                    <Th className="w-[14%] !px-3 !py-1.5 text-center">Durum</Th>
                    <Th className="w-[10%] !px-3 !py-1.5 text-center">
                      <span className="sr-only">İşlemler</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <EmptyRow colSpan={6}>
                      <Loader2
                        className="mx-auto mb-2 size-5 animate-spin"
                        aria-hidden
                      />
                      Araçlar yükleniyor...
                    </EmptyRow>
                  ) : rows.length === 0 ? (
                    <EmptyRow colSpan={6}>
                      {vehicles.length === 0
                        ? "Henüz araç eklenmedi."
                        : "Aramaya uygun araç bulunamadı."}
                    </EmptyRow>
                  ) : (
                    rows.map((vehicle) => {
                      return (
                        <tr
                          key={vehicle.id}
                          className={cn(
                            "border-b border-secondary transition-colors last:border-b-0 hover:bg-secondary/40",
                            selected?.id === vehicle.id && "bg-secondary",
                            !vehicle.isActive && "text-muted-foreground",
                          )}
                        >
                          <td className="whitespace-nowrap px-3 py-1 text-center">
                            <Link
                              href={`/araclar/${vehicle.id}`}
                              aria-label={`${vehicle.plate} araç detayını aç`}
                              className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-ring"
                            >
                              <PlateBadge
                                plate={vehicle.plate}
                                className={cn(!vehicle.isActive && "opacity-50")}
                              />
                            </Link>
                          </td>
                          <td className="px-3 py-1 text-center">
                            {/* Model ve aracı kullanan kişi tek satırda */}
                            <div
                              className="truncate leading-5"
                              title={
                                vehicle.currentAssignment
                                  ? `${vehicle.brandModel} · ${fullName(vehicle.currentAssignment.user)}`
                                  : vehicle.brandModel
                              }
                            >
                              <span className="text-muted-foreground">
                                {vehicle.brandModel}
                              </span>
                              {vehicle.currentAssignment && (
                                <span className="text-xs text-subtle">
                                  {" · "}
                                  {fullName(vehicle.currentAssignment.user)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-1 text-center">
                            <UsageSelect
                              vehicle={vehicle}
                              disabled={pendingId !== null}
                              onChange={(usageType) =>
                                void handleUsageChange(vehicle, usageType)
                              }
                            />
                          </td>

                          <td className="px-3 py-1 text-center">
                            <LocationPicker
                              vehicle={vehicle}
                              cities={cities}
                              citiesLoading={citiesLoading}
                              citiesError={citiesError}
                              pending={pendingId === vehicle.id}
                              disabled={pendingId !== null}
                              onSelect={(location, city) =>
                                void handleLocationChange(vehicle, location, city)
                              }
                            />
                          </td>

                          <td className="px-3 py-1 text-center">
                            <ActiveSwitch
                              checked={vehicle.isActive}
                              pending={pendingId === vehicle.id}
                              disabled={pendingId !== null}
                              label={`${vehicle.plate} aktif`}
                              onChange={() => void handleToggleActive(vehicle)}
                            />
                          </td>
                          <td className="px-3 py-1 text-center">
                            <div className="flex justify-center">
                              <IconAction
                                label="Bilgileri düzenle"
                                onClick={() =>
                                  setPanel({ mode: "edit", vehicleId: vehicle.id })
                                }
                                active={selected?.id === vehicle.id}
                              >
                                <Pencil className="size-3.5" aria-hidden />
                              </IconAction>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {!isLoading && rows.length > 0 && (
              <p className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground tabular-nums">
                {rows.length === vehicles.length
                  ? `${vehicles.length} araç`
                  : `${rows.length} / ${vehicles.length} araç`}
              </p>
            )}
          </div>
        </section>

        {panel && (
          // Telefonda ve tablette tam ekran açılır; geniş ekranda listenin yanında durur
          <aside className="fixed inset-0 z-40 overflow-y-auto bg-background p-3 sm:p-6 lg:sticky lg:inset-auto lg:top-6 lg:z-auto lg:min-w-0 lg:flex-[1_1_320px] lg:overflow-visible lg:bg-transparent lg:p-0">
            <VehicleFormPanel
              key={panel.mode === "edit" ? panel.vehicleId : "create"}
              vehicle={selected ?? null}
              onCancel={() => setPanel(null)}
              onDone={handleDone}
            />
          </aside>
        )}
      </div>
    </div>
  );
}

/* ===================== Konum seçici ===================== */

// Panelde "İstanbul" başlığı altında durdukları için kısa adlar yeterli
const ISTANBUL_SIDES: { value: "EUROPE" | "ANATOLIA"; label: string }[] = [
  { value: "EUROPE", label: "Avrupa" },
  { value: "ANATOLIA", label: "Anadolu" },
];

const POPOVER_WIDTH = 256;
const POPOVER_GAP = 6;
const VIEWPORT_MARGIN = 8;

const TR_FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

// "canakkale" yazınca "Çanakkale" da bulunsun diye Türkçe karakterleri sadeleştir
function foldTr(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/[çğıöşü]/g, (ch) => TR_FOLD[ch] ?? ch)
    .replace(/\s+/g, "");
}

function formatPlateCode(code: number) {
  return String(code).padStart(2, "0");
}

function PlateCodeChip({ code, className }: { code: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 min-w-[26px] shrink-0 items-center justify-center rounded border border-border bg-secondary px-1 font-mono text-[11px] font-semibold tabular-nums text-muted-foreground",
        className,
      )}
    >
      {formatPlateCode(code)}
    </span>
  );
}

/**
 * Hücrede kısa bir özet (plaka kodu + konum) gösterir; tıklanınca
 * İstanbul yakaları ve aranabilir il listesinden oluşan bir panel açılır.
 * Panel body'ye taşınır, böylece tablonun kaydırma kutusu onu kesmez.
 */
function LocationPicker({
  vehicle,
  cities,
  citiesLoading,
  citiesError,
  pending,
  disabled,
  onSelect,
}: {
  vehicle: Vehicle;
  cities: City[];
  citiesLoading: boolean;
  citiesError: string | null;
  pending: boolean;
  disabled: boolean;
  onSelect: (location: VehicleLocation, city: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listboxId = useId();

  const currentCity = vehicle.location === "OTHER" ? vehicle.city : null;
  const currentCityCode =
    currentCity !== null
      ? (cities.find((item) => item.name === currentCity)?.plateCode ?? null)
      : null;

  const isUnset = vehicle.location === null;
  const tone = vehicle.location ? LOCATION_TONES[vehicle.location] : null;
  const triggerCode =
    vehicle.location === "EUROPE" || vehicle.location === "ANATOLIA"
      ? 34
      : currentCityCode;
  const triggerLabel =
    vehicle.location === "EUROPE"
      ? "Avrupa Yakası"
      : vehicle.location === "ANATOLIA"
        ? "Anadolu Yakası"
        : vehicle.location === "OTHER"
          ? (currentCity ?? "Şehir dışı")
          : "Konum seçiniz";
  const triggerTitle =
    vehicle.location === "OTHER"
      ? `Şehir dışı · ${currentCity ?? "il belirtilmemiş"}`
      : vehicle.location
        ? `İstanbul · ${triggerLabel}`
        : triggerLabel;

  const filtered = useMemo(() => {
    const q = foldTr(query);
    if (!q) return cities;

    if (/^\d+$/.test(q)) {
      return cities.filter(
        (item) =>
          formatPlateCode(item.plateCode).startsWith(q) ||
          String(item.plateCode).startsWith(q),
      );
    }

    // Baştan eşleşenler önce, içinde geçenler sonra
    const starts: City[] = [];
    const contains: City[] = [];
    for (const item of cities) {
      const name = foldTr(item.name);
      if (name.startsWith(q)) starts.push(item);
      else if (name.includes(q)) contains.push(item);
    }
    return [...starts, ...contains];
  }, [cities, query]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    // İçeriğin doğal yüksekliği, kenarlık dahil (maxHeight ile kısılmış olsa bile)
    const el = popoverRef.current;
    const naturalHeight = el
      ? el.scrollHeight + (el.offsetHeight - el.clientHeight)
      : 380;
    const spaceBelow = viewportH - rect.bottom - POPOVER_GAP - VIEWPORT_MARGIN;
    const spaceAbove = rect.top - POPOVER_GAP - VIEWPORT_MARGIN;

    // Altta sığıyorsa alta; sığmıyorsa hangi tarafta daha çok yer varsa oraya
    const placeAbove = naturalHeight > spaceBelow && spaceAbove > spaceBelow;
    const room = Math.max(placeAbove ? spaceAbove : spaceBelow, 0);
    // Hiçbir tarafa sığmıyorsa ekran yüksekliğini kullan, içi kayar
    const maxHeight = Math.min(
      naturalHeight,
      room >= 160 ? room : viewportH - VIEWPORT_MARGIN * 2,
    );

    let top = placeAbove
      ? rect.top - POPOVER_GAP - maxHeight
      : rect.bottom + POPOVER_GAP;
    top = Math.min(
      Math.max(VIEWPORT_MARGIN, top),
      viewportH - VIEWPORT_MARGIN - maxHeight,
    );

    // Dar ekranda panel de daralır; yatayda her zaman ekranın içinde kalır
    const width = Math.min(POPOVER_WIDTH, viewportW - VIEWPORT_MARGIN * 2);
    const left = Math.max(
      VIEWPORT_MARGIN,
      Math.min(rect.left, viewportW - width - VIEWPORT_MARGIN),
    );

    setPosition({ top, left, width, maxHeight });
  }, []);

  function openPicker() {
    setQuery("");
    const index = cities.findIndex((item) => item.name === currentCity);
    setActiveIndex(index >= 0 ? index : 0);
    setOpen(true);
  }

  function closePicker(returnFocus = true) {
    setOpen(false);
    setPosition(null);
    if (returnFocus) triggerRef.current?.focus();
  }

  function choose(location: VehicleLocation, city: string | null = null) {
    closePicker();
    onSelect(location, city);
  }

  // Açılınca konumla (önce görünmez çizilir, ölçülür, sonra yerleştirilir)
  useLayoutEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    updatePosition();
  }, [open, updatePosition]);

  const ready = position !== null;

  useEffect(() => {
    // Telefonda otomatik odak klavyeyi açar, sayfa kayar ve panel kapanır;
    // bu yüzden yalnızca fareli cihazlarda arama kutusuna odaklan
    if (!open || !ready) return;
    if (window.matchMedia("(pointer: fine)").matches) {
      searchRef.current?.focus({ preventScroll: true });
    } else {
      popoverRef.current?.focus({ preventScroll: true });
    }
  }, [open, ready]);

  // Dışarı tıklama, sayfa kaydırma ve pencere boyutu
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      )
        return;
      closePicker(false);
    }

    function handleScroll(event: Event) {
      if (popoverRef.current?.contains(event.target as Node)) return;
      closePicker(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", updatePosition);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", updatePosition);
    };
    // closePicker her çizimde yeniden oluşur; yalnızca açılıp kapanmaya bağlı
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, updatePosition]);

  // Klavyeyle gezilen il listede görünür kalsın
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (!list || !item) return;

    if (item.offsetTop < list.scrollTop) {
      list.scrollTop = item.offsetTop - 6;
    } else if (item.offsetTop + item.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = item.offsetTop + item.offsetHeight - list.clientHeight + 6;
    }
  }, [activeIndex, open, ready]);

  // activeIndex her zaman listenin içinde (liste boşsa 0); -1 asla oluşmaz
  const lastIndex = Math.max(filtered.length - 1, 0);
  const safeIndex = Math.min(Math.max(activeIndex, 0), lastIndex);

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex(Math.min(Math.max(safeIndex + step, 0), lastIndex));
    } else if (event.key === "Home" || event.key === "End") {
      if (filtered.length === 0) return;
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : lastIndex);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const city = filtered[safeIndex];
      if (city) choose("OTHER", city.name);
    }
  }

  const activeCity = filtered.length > 0 ? filtered[safeIndex] : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${vehicle.plate} konumu: ${triggerTitle}`}
        title={triggerTitle}
        disabled={disabled}
        onClick={() => (open ? closePicker() : openPicker())}
        className={cn(
          "inline-flex h-6 w-41 max-w-full md:w-50 items-center gap-1.5 rounded-md border pl-0.5 pr-1.5 text-left text-xs transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
          "disabled:cursor-not-allowed disabled:opacity-60",
          isUnset || !tone
            ? "border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950/40 pl-1.5 text-amber-800 dark:text-amber-300"
            : tone.trigger,
          open && "ring-2 ring-ring ring-offset-1",
        )}
      >
        {pending ? (
          <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden />
        ) : triggerCode !== null ? (
          <PlateCodeChip code={triggerCode} className={tone?.chip} />
        ) : (
          <MapPin className="size-3.5 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate font-medium">{triggerLabel}</span>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 opacity-60 transition-transform",
            open && "rotate-180",
          )}
          aria-hidden
        />
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={`${vehicle.plate} konumunu seç`}
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                closePicker();
              }
            }}
            style={
              position
                ? {
                  top: position.top,
                  left: position.left,
                  width: position.width,
                  maxHeight: position.maxHeight,
                }
                : { top: 0, left: 0, width: POPOVER_WIDTH, visibility: "hidden" }
            }
            className="vehicle-compact-scale fixed z-50 overflow-y-auto outline-none overscroll-contain rounded-xl border border-border bg-popover text-popover-foreground shadow-lg"
          >
            {/* İstanbul */}
            <div className="p-3">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-subtle">
                İstanbul yakası
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {ISTANBUL_SIDES.map((side) => {
                  const active = vehicle.location === side.value;
                  const sideTone = LOCATION_TONES[side.value];
                  return (
                    <button
                      key={side.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => choose(side.value)}
                      className={cn(
                        "flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-[13px] transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        active
                          ? sideTone.active
                          : "border-border text-foreground hover:bg-secondary",
                      )}
                    >
                      {active ? (
                        <Check className={cn("size-3.5 shrink-0", sideTone.check)} aria-hidden />
                      ) : (
                        <span className={cn("size-2 shrink-0 rounded-full", sideTone.dot)} aria-hidden />
                      )}
                      {side.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Şehir dışı */}
            <div className="border-t border-border">
              <div className="flex items-center justify-between gap-2 px-3 pb-2 pt-3">
                <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-subtle">
                  <span
                    className={cn("size-2 rounded-full", LOCATION_TONES.OTHER.dot)}
                    aria-hidden
                  />
                  Şehir dışı
                </p>
                {currentCity && (
                  <span className="truncate text-[11px] text-muted-foreground">
                    Seçili: <span className="font-medium text-foreground">{currentCity}</span>
                  </span>
                )}
              </div>

              <div className="px-3 pb-2">
                <div className="flex h-9 items-center gap-2 rounded-lg border border-input bg-background px-2.5 focus-within:border-ring">
                  <Search className="size-3.5 shrink-0 text-subtle" aria-hidden />
                  <input
                    ref={searchRef}
                    type="text"
                    role="combobox"
                    aria-expanded
                    aria-controls={listboxId}
                    aria-autocomplete="list"
                    aria-activedescendant={
                      activeCity ? `${listboxId}-${activeCity.id}` : undefined
                    }
                    aria-label="İl ara"
                    placeholder="İl adı veya plaka kodu"
                    value={query}
                    disabled={citiesLoading || citiesError !== null}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={handleSearchKeyDown}
                    className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle disabled:cursor-not-allowed"
                  />
                </div>
              </div>

              <ul
                ref={listRef}
                id={listboxId}
                role="listbox"
                aria-label="İller"
                className="relative h-56 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
              >
                {citiesLoading ? (
                  <li className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    İller yükleniyor…
                  </li>
                ) : citiesError ? (
                  <li className="flex h-full items-center justify-center gap-2 px-4 text-center text-xs text-warning">
                    <CircleAlert className="size-4 shrink-0" aria-hidden />
                    {citiesError}
                  </li>
                ) : filtered.length === 0 ? (
                  <li className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    “{query}” ile eşleşen il yok.
                  </li>
                ) : (
                  filtered.map((city, index) => {
                    const selected = city.name === currentCity;
                    return (
                      <li
                        key={city.id}
                        id={`${listboxId}-${city.id}`}
                        role="option"
                        aria-selected={selected}
                        data-index={index}
                        onMouseMove={() => setActiveIndex(index)}
                        // Odak arama kutusunda kalsın
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => choose("OTHER", city.name)}
                        className={cn(
                          "flex h-8 cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13px]",
                          index === safeIndex && "bg-secondary",
                          selected && LOCATION_TONES.OTHER.active,
                        )}
                      >
                        <PlateCodeChip
                          code={city.plateCode}
                          className={selected ? LOCATION_TONES.OTHER.chip : undefined}
                        />
                        <span className="min-w-0 flex-1 truncate">{city.name}</span>
                        {selected && (
                          <Check
                            className={cn("size-3.5 shrink-0", LOCATION_TONES.OTHER.check)}
                            aria-hidden
                          />
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Satırdaki tür seçimi: her türün kendi rengi var */
function UsageSelect({
  vehicle,
  disabled,
  onChange,
}: {
  vehicle: Vehicle;
  disabled: boolean;
  onChange: (usageType: VehicleUsage) => void;
}) {
  const isUnset = vehicle.usageType === null;

  return (
    <select
      aria-label={`${vehicle.plate} kullanım türü`}
      value={vehicle.usageType ?? ""}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as VehicleUsage)}
      className={cn(
        "h-6 w-28 max-w-full cursor-pointer rounded-md border px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-60",
        isUnset
          ? "border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300" // Seçilmedi: sarı
          : vehicle.usageType === "POOL"
            ? "border-cyan-400 bg-cyan-50 dark:bg-cyan-950/40 text-cyan-800 dark:text-cyan-300" // Değişken: turkuaz
            : "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300", // Sabit: yeşil
      )}
    >
      {/* Açılan listede seçenekler her zaman beyaz zeminde, koyu yazıyla */}
      {isUnset && (
        <option value="" disabled className="bg-popover text-subtle">
          Seçilmedi
        </option>
      )}
      <option value="POOL" className="bg-popover text-foreground">
        {USAGE_LABELS.POOL}
      </option>
      <option value="FIXED" className="bg-popover text-foreground">
        {USAGE_LABELS.FIXED}
      </option>
    </select>
  );
}

function ActiveSwitch({
  checked,
  pending,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  pending: boolean;
  disabled: boolean;
  label: string;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-busy={pending}
      disabled={disabled}
      onClick={onChange}
      className="group inline-flex w-fit items-center gap-2 disabled:cursor-not-allowed"
    >
      <span
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors group-disabled:opacity-50",
          "group-focus-visible:ring-2 group-focus-visible:ring-ring",
          checked
            ? "border-emerald-600 bg-emerald-500"
            : "border-red-600 bg-red-500",
        )}
      >
        <span
          className={cn(
            "inline-block size-3.5 rounded-full bg-white dark:bg-card shadow-sm transition-transform",
            checked ? "translate-x-4.5" : "translate-x-0.5",
          )}
        />
      </span>

      <span
        className={cn(
          "text-xs font-medium",
          pending
            ? "text-muted-foreground"
            : checked
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-red-600 dark:text-red-400",
        )}
      >
        {pending ? "Kaydediliyor…" : checked ? "Aktif" : "Pasif"}
      </span>
    </button>
  );
}

/** Kişiler ekranındaki küçük ikon butonunun aynısı: satırlar kompakt kalsın */
function IconAction({
  label,
  onClick,
  disabled,
  active,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="group/tip relative">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(
          // Açık turkuaz kare, koyu petrol ikon; üzerine gelince sidebar rengine döner
          "flex size-7 items-center justify-center rounded-md border border-accent bg-accent/50 text-primary transition-colors",
          "hover:border-primary hover:bg-primary hover:text-primary-foreground",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:border-transparent disabled:bg-secondary disabled:text-subtle disabled:opacity-60",
          active && "border-primary bg-primary text-primary-foreground",
        )}
      >
        {children}
      </button>
      <span
        role="tooltip"
        className={cn(
          "pointer-events-none absolute right-0 top-full z-20 mt-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] font-medium text-background opacity-0 shadow-md transition-opacity",
          "group-hover/tip:opacity-100 group-focus-within/tip:opacity-100",
        )}
      >
        {label}
      </span>
    </div>
  );
}