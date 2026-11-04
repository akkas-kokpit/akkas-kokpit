"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { ApiError } from "@/lib/api";
import {
  fetchVehicleAlerts,
  VEHICLE_RECORDS_CHANGED,
  type VehicleAlertDto,
} from "@/lib/vehicle-records";

import { navigationItems } from "../_lib/navigation";
import { hasPermission } from "../_lib/permissions";
import {
  ALERT_DAYS,
  AlertsBellView,
  type VehicleAlert,
} from "./screens/vehicles/vehicle-alerts-bell";

/** Üst menüdeki zil kaç dakikada bir kendini yenilesin */
const REFRESH_MS = 5 * 60 * 1000;

/** "Tümünü gör" bağlantısının gittiği sayfa */
const UPCOMING_HREF = "/arac-yaklasanlar";

const KIND_LABELS = {
  POLICY: "Poliçeler",
  TAX: "Vergiler",
  INSPECTION: "Muayene",
} as const;

function toAlert(alert: VehicleAlertDto): VehicleAlert {
  return {
    id: alert.id,
    vehicleId: alert.vehicleId,
    plate: alert.plate,
    kind: KIND_LABELS[alert.kind],
    title: alert.title,
    detail: alert.detail,
    due: alert.dueDate,
    days: alert.daysLeft,
  };
}

/**
 * Üst menüde, her sayfada görünen araç bildirimleri zili.
 * Bütün aktif araçların 15 gün içinde biten poliçe, vergi ve muayenelerini gösterir.
 * Kayıt eklenince/silinince, sekmeye geri dönülünce ve 5 dakikada bir yenilenir.
 */
export function HeaderVehicleAlerts() {
  const user = useSessionUser();
  const [alerts, setAlerts] = useState<VehicleAlert[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isForbidden, setIsForbidden] = useState(false);

  // Yaklaşanlar sayfası menüde hangi izne bağlıysa bağlantı da ona bakar
  const upcomingItem = navigationItems.find(
    (item) => item.href === UPCOMING_HREF,
  );
  const canOpenUpcoming =
    !!upcomingItem && hasPermission(user, upcomingItem.permission);

  const load = useCallback(async () => {
    try {
      const list = await fetchVehicleAlerts(ALERT_DAYS);
      setAlerts(list.map(toAlert));
    } catch (err) {
      // İzni yoksa zili hiç gösterme; diğer hatalarda son listeyi koru
      if (err instanceof ApiError && err.status === 403) setIsForbidden(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();

    const refresh = () => void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener(VEHICLE_RECORDS_CHANGED, refresh);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener(VEHICLE_RECORDS_CHANGED, refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  if (isForbidden) return null;

  return (
    <AlertsBellView
      alerts={alerts}
      scope="Tüm araçlar"
      isLoading={isLoading}
      variant="header"
      footer={
        canOpenUpcoming ? (
          <Link
            href={UPCOMING_HREF}
            className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
          >
            Yaklaşanlar sayfasında tümünü gör
            <ArrowRight className="size-3.5" aria-hidden />
          </Link>
        ) : undefined
      }
    />
  );
}