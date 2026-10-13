"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CircleAlert, CircleCheck, Plus, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fetchAssignableUsers,
  fetchVehicles,
  fullName,
  type AssignableUser,
  type Vehicle,
} from "@/lib/vehicles";

import { AssignPanel } from "./vehicles/assign-panel";
import { CreateVehiclePanel } from "./vehicles/create-vehicle-panel";

type Filter = "all" | "assigned" | "free";

type Panel = { mode: "assign"; vehicleId: number } | { mode: "create" } | null;

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "assigned", label: "Atanmış" },
  { value: "free", label: "Boşta" },
];

function toSearchText(value: string) {
  return value.toLocaleLowerCase("tr-TR").replace(/\s+/g, "");
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("tr-TR");
}

export function VehiclesScreen() {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [users, setUsers] = useState<AssignableUser[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [panel, setPanel] = useState<Panel>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [vehicleList, userList] = await Promise.all([
        fetchVehicles(),
        fetchAssignableUsers(),
      ]);
      setVehicles(vehicleList);
      setUsers(userList);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Veriler yüklenemedi.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredVehicles = useMemo(() => {
    const query = toSearchText(search);

    return vehicles.filter((vehicle) => {
      if (filter === "assigned" && !vehicle.currentAssignment) return false;
      if (filter === "free" && vehicle.currentAssignment) return false;
      if (!query) return true;

      const assignee = vehicle.currentAssignment
        ? fullName(vehicle.currentAssignment.user)
        : "";

      return [vehicle.plate, vehicle.brandModel, assignee].some((text) =>
        toSearchText(text).includes(query),
      );
    });
  }, [vehicles, search, filter]);

  const freeCount = vehicles.filter((v) => !v.currentAssignment).length;

  const selectedVehicle =
    panel?.mode === "assign"
      ? vehicles.find((vehicle) => vehicle.id === panel.vehicleId)
      : undefined;

  async function handleDone(message: string) {
    setNotice(message);
    setPanel(null);
    await loadData();
  }

  function openPanel(next: Panel) {
    setNotice(null);
    setPanel(next);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-semibold tracking-tight">
            Araçlar ve atamalar
          </h1>
          <p className="text-sm text-muted-foreground">
            Her araç tek kişiye, her kişi tek araca atanabilir.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-lg border border-border bg-popover px-3 py-2 font-mono text-[13px] text-muted-foreground">
            {vehicles.length} araç
          </span>
          <span className="rounded-lg border border-border bg-popover px-3 py-2 font-mono text-[13px] text-muted-foreground">
            {freeCount} boşta
          </span>
          <Button
            onClick={() => openPanel({ mode: "create" })}
            className="h-10 gap-2"
          >
            <Plus className="size-4" aria-hidden />
            Araç ekle
          </Button>
        </div>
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

      {loadError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-warning-border bg-warning-muted px-4 py-3 text-sm text-warning"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{loadError}</span>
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
              aria-label="Atama durumuna göre filtrele"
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
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="text-left font-mono text-xs tracking-[0.06em] text-subtle">
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    PLAKA
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    ARAÇ
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    ATANAN KİŞİ
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 font-medium"
                  >
                    ATAMA TARİHİ
                  </th>
                  <th
                    scope="col"
                    className="border-b border-border px-[18px] py-3.5 text-right font-medium"
                  >
                    İŞLEM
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
                ) : filteredVehicles.length === 0 ? (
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
                  filteredVehicles.map((vehicle) => {
                    const assignment = vehicle.currentAssignment;
                    const isSelected = selectedVehicle?.id === vehicle.id;

                    return (
                      <tr
                        key={vehicle.id}
                        className={cn(
                          "border-b border-secondary last:border-b-0",
                          isSelected && "bg-secondary",
                        )}
                      >
                        <td className="px-[18px] py-3.5 font-mono font-medium tracking-[0.04em] whitespace-nowrap">
                          {vehicle.plate}
                        </td>
                        <td className="px-[18px] py-3.5 text-muted-foreground">
                          {vehicle.brandModel}
                        </td>
                        <td className="px-[18px] py-3.5">
                          {assignment ? (
                            fullName(assignment.user)
                          ) : (
                            <span className="rounded-full border border-dashed border-ring px-2.5 py-0.5 text-xs text-muted-foreground">
                              Boşta
                            </span>
                          )}
                        </td>
                        <td className="px-[18px] py-3.5 font-mono text-muted-foreground">
                          {assignment ? formatDate(assignment.startedAt) : "—"}
                        </td>
                        <td className="px-[18px] py-2.5 text-right">
                          <Button
                            size="sm"
                            variant={assignment ? "outline" : "default"}
                            onClick={() =>
                              openPanel({
                                mode: "assign",
                                vehicleId: vehicle.id,
                              })
                            }
                            className="h-9"
                          >
                            {assignment ? "Değiştir" : "Ata"}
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
            {panel.mode === "create" ? (
              <CreateVehiclePanel
                onCancel={() => setPanel(null)}
                onDone={handleDone}
              />
            ) : selectedVehicle ? (
              <AssignPanel
                key={selectedVehicle.id}
                vehicle={selectedVehicle}
                users={users}
                onCancel={() => setPanel(null)}
                onDone={handleDone}
              />
            ) : null}
          </aside>
        )}
      </div>
    </div>
  );
}
