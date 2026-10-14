"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchVehicles,
  fullName,
  updateVehicle,
  USAGE_LABELS,
  type Vehicle,
  type VehicleUsage,
} from "@/lib/vehicles";

import { VehicleFormPanel } from "./vehicles/vehicle-form-panel";

type Panel = { mode: "create" } | { mode: "edit"; vehicleId: number } | null;
type UsageFilter = "all" | VehicleUsage;

const FILTERS: { value: UsageFilter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "POOL", label: "Değişken" },
  { value: "FIXED", label: "Sabit" },
];

// Değişkenler önce, sabitler sonra
const USAGE_ORDER: Record<VehicleUsage, number> = { POOL: 0, FIXED: 1 };

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function formatUntil(iso: string) {
  return new Date(iso).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Istanbul",
  });
}

export function VehiclesScreen() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<UsageFilter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setVehicles(await fetchVehicles());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Araçlar yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const rows = useMemo(() => {
    const query = toSearchText(search);

    return vehicles
      .filter((vehicle) => {
        if (filter !== "all" && vehicle.usageType !== filter) return false;
        if (!query) return true;

        const holder = vehicle.currentAssignment
          ? fullName(vehicle.currentAssignment.user)
          : "";

        return [vehicle.plate, vehicle.brandModel, holder].some((text) =>
          toSearchText(text).includes(query),
        );
      })
      .sort(
        (a, b) =>
          Number(b.isActive) - Number(a.isActive) ||
          USAGE_ORDER[a.usageType] - USAGE_ORDER[b.usageType] ||
          a.plate.localeCompare(b.plate, "tr"),
      );
  }, [vehicles, search, filter]);

  const poolCount = vehicles.filter((v) => v.usageType === "POOL").length;
  const fixedCount = vehicles.length - poolCount;

  const selected =
    panel?.mode === "edit"
      ? vehicles.find((v) => v.id === panel.vehicleId)
      : undefined;

  async function handleDone(message: string) {
    setNotice(message);
    setPanel(null);
    await load();
  }

  function openPanel(next: Panel) {
    setNotice(null);
    setError(null);
    setPanel(next);
  }

  async function handleUsageChange(vehicle: Vehicle, usageType: VehicleUsage) {
    if (usageType === vehicle.usageType) return;

    setNotice(null);
    setError(null);
    setPendingId(vehicle.id);

    try {
      await updateVehicle(vehicle.id, { usageType });
      setNotice(
        `${vehicle.plate} artık ${USAGE_LABELS[usageType].toLocaleLowerCase("tr-TR")} araç.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tür değiştirilemedi.");
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">Araçlar</h1>
          <p className="text-sm text-muted-foreground">
            {poolCount} değişken, {fixedCount} sabit araç
          </p>
        </div>
        <Button
          onClick={() => openPanel({ mode: "create" })}
          className="h-10 gap-2"
        >
          <Plus className="size-4" aria-hidden />
          Araç ekle
        </Button>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-lg border border-border bg-card px-4 py-3 text-sm"
        >
          <CircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Bildirimi kapat"
            className="text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Uyarıyı kapat"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-start gap-6">
        <section className="flex min-w-0 flex-[999_1_600px] flex-col gap-3.5">
          <div className="flex flex-wrap gap-2.5">
            <div className="flex h-11 min-w-[240px] flex-1 items-center gap-2.5 rounded-lg border border-input bg-popover px-3.5">
              <Search className="size-4 text-subtle" aria-hidden />
              <label htmlFor="vehicle-search" className="sr-only">
                Plaka, araç veya kişi ara
              </label>
              <input
                id="vehicle-search"
                type="search"
                placeholder="Plaka, araç veya kişi ara"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-subtle"
              />
            </div>

            <div
              role="group"
              aria-label="Türe göre filtrele"
              className="flex rounded-lg border border-border bg-popover p-1"
            >
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filter === item.value}
                  onClick={() => setFilter(item.value)}
                  className={cn(
                    "h-[34px] rounded-md px-3.5 text-[13px] transition-colors",
                    filter === item.value
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[680px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-subtle">
                  <th
                    scope="col"
                    className="w-[150px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Plaka
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Araç
                  </th>
                  <th
                    scope="col"
                    className="w-[150px] border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Tür
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    Şu an kimde
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 text-right font-medium"
                  >
                    <span className="sr-only">İşlem</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-[18px] py-10 text-center text-muted-foreground"
                    >
                      Araçlar yükleniyor...
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-[18px] py-10 text-center text-muted-foreground"
                    >
                      {vehicles.length === 0
                        ? "Henüz araç eklenmedi."
                        : "Aramaya uygun araç bulunamadı."}
                    </td>
                  </tr>
                ) : (
                  rows.map((vehicle) => {
                    const assignment = vehicle.currentAssignment;

                    return (
                      <tr
                        key={vehicle.id}
                        className={cn(
                          "border-b border-secondary last:border-b-0",
                          selected?.id === vehicle.id && "bg-secondary",
                          !vehicle.isActive && "text-muted-foreground",
                        )}
                      >
                        <td className="px-[18px] py-3.5 whitespace-nowrap">
                          <span className="font-mono font-medium tracking-[0.04em]">
                            {vehicle.plate}
                          </span>
                          {!vehicle.isActive && (
                            <span className="ml-2 rounded-full border border-dashed border-ring px-2 py-0.5 text-xs">
                              Pasif
                            </span>
                          )}
                        </td>
                        <td className="px-[18px] py-3.5 text-muted-foreground">
                          {vehicle.brandModel}
                        </td>
                        <td className="px-[18px] py-2.5">
                          <label
                            htmlFor={`usage-${vehicle.id}`}
                            className="sr-only"
                          >
                            {vehicle.plate} kullanım türü
                          </label>
                          <select
                            id={`usage-${vehicle.id}`}
                            value={vehicle.usageType}
                            disabled={pendingId === vehicle.id}
                            onChange={(event) =>
                              void handleUsageChange(
                                vehicle,
                                event.target.value as VehicleUsage,
                              )
                            }
                            className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm disabled:opacity-60"
                          >
                            <option value="POOL">{USAGE_LABELS.POOL}</option>
                            <option value="FIXED">{USAGE_LABELS.FIXED}</option>
                          </select>
                        </td>
                        <td className="px-[18px] py-3.5">
                          {assignment ? (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-foreground">
                                {fullName(assignment.user)}
                              </span>
                              {assignment.endedAt && (
                                <span className="text-xs text-subtle tabular-nums">
                                  {formatUntil(assignment.endedAt)} iade
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-muted-foreground">Boşta</span>
                          )}
                        </td>
                        <td className="px-[18px] py-2.5 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              openPanel({ mode: "edit", vehicleId: vehicle.id })
                            }
                            className="h-9"
                          >
                            Düzenle
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {panel && (
          <aside className="min-w-0 flex-[1_1_320px]">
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
