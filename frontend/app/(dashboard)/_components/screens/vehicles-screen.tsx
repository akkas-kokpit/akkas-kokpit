"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  CircleAlert,
  Loader2,
  Pencil,
  Plus,
  Search,
} from "lucide-react";

import { EmptyRow, RowAction, Th } from "@/components/data-table";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchVehicles,
  fullName,
  updateVehicle,
  UNSET_USAGE_LABEL,
  USAGE_LABELS,
  type Vehicle,
  type VehicleUsage,
} from "@/lib/vehicles";

import { PlateBadge } from "./assignments/plate-badge";
import { VehicleFormPanel } from "./vehicles/vehicle-form-panel";

type Panel = { mode: "create" } | { mode: "edit"; vehicleId: number } | null;
type UsageFilter = "all" | VehicleUsage | "UNSET";
type StatusFilter = "all" | "active" | "inactive";

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "active", label: "Aktif" },
  { value: "inactive", label: "Pasif" },
];

// Türü belirlenmemişler en üstte, sonra değişkenler, sonra sabitler
function usageRank(usage: VehicleUsage | null) {
  if (usage === null) return 0;
  return usage === "POOL" ? 1 : 2;
}

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

export function VehiclesScreen() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [usageFilter, setUsageFilter] = useState<UsageFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);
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

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-[22px] font-semibold tracking-tight sm:text-[26px]">Araçlar</h1>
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
                        onClick={() => setPanel({ mode: "edit", vehicleId: vehicle.id })}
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
            <div className="hidden max-h-[calc(100dvh-250px)] min-h-[280px] overflow-auto @2xl:block">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-subtle">
                    {/* 5 eşit sütun */}
                    <Th className="w-[20%]">Plaka</Th>
                    <Th className="w-[20%]">Araç</Th>
                    <Th className="w-[20%]">
                      {/* Türe göre filtre: başlığın kendisi açılır menü */}
                      <label htmlFor="usage-filter" className="sr-only">
                        Türe göre filtrele
                      </label>
                      {/* Görünen kısım: filtre yokken "Tür", seçiliyken seçimin adı.
                          Üstüne görünmez bir select yerleşir; menüde "Tümü" de var. */}
                      <span
                        className={cn(
                          "relative -ml-2 inline-flex h-7 max-w-full items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors",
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
                    <Th className="w-[20%]">Durum</Th>
                    <Th className="w-[20%] text-right">
                      <span className="sr-only">İşlemler</span>
                    </Th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <EmptyRow colSpan={5}>
                      <Loader2
                        className="mx-auto mb-2 size-5 animate-spin"
                        aria-hidden
                      />
                      Araçlar yükleniyor...
                    </EmptyRow>
                  ) : rows.length === 0 ? (
                    <EmptyRow colSpan={5}>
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
                          <td className="whitespace-nowrap px-3.5 py-1">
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
                          <td className="px-3.5 py-1">
                            <div className="flex min-w-0 flex-col">
                              <span
                                className="truncate leading-5 text-muted-foreground"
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
                          </td>
                          <td className="px-3.5 py-1">
                            <UsageSelect
                              vehicle={vehicle}
                              disabled={pendingId !== null}
                              onChange={(usageType) =>
                                void handleUsageChange(vehicle, usageType)
                              }
                            />
                          </td>
                          <td className="px-3.5 py-1">
                            <ActiveSwitch
                              checked={vehicle.isActive}
                              pending={pendingId === vehicle.id}
                              disabled={pendingId !== null}
                              label={`${vehicle.plate} aktif`}
                              onChange={() => void handleToggleActive(vehicle)}
                            />
                          </td>
                          <td className="px-3.5 py-1">
                            <div className="flex justify-end">
                              <RowAction
                                label="Bilgileri düzenle"
                                onClick={() =>
                                  setPanel({
                                    mode: "edit",
                                    vehicleId: vehicle.id,
                                  })
                                }
                                active={selected?.id === vehicle.id}
                              >
                                <Pencil className="size-4" aria-hidden />
                              </RowAction>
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
              <p className="border-t border-border px-3.5 py-1.5 text-xs text-muted-foreground tabular-nums">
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
        "h-6 w-[112px] max-w-full cursor-pointer rounded-md border px-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 disabled:opacity-60",
        isUnset
          ? "border-dashed border-amber-400 bg-amber-50 text-amber-800" // Seçilmedi: sarı
          : vehicle.usageType === "POOL"
            ? "border-cyan-400 bg-cyan-50 text-cyan-800" // Değişken: turkuaz
            : "border-emerald-400 bg-emerald-50 text-emerald-800", // Sabit: yeşil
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
            "inline-block size-3.5 rounded-full bg-white shadow-sm transition-transform",
            checked ? "translate-x-[18px]" : "translate-x-[2px]",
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