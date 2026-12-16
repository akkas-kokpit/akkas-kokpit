"use client";

import {
  fetchImportantUnreadCount,
  REPORTS_CHANGED_EVENT,
} from "@/lib/work-reports";

import { useNotificationCounts, usePolledCount } from "./nav-badge";

const REPORT_EVENTS = [REPORTS_CHANGED_EVENT];

async function noImportant(): Promise<number> {
  return 0;
}

/**
 * Okunmamış "Önemli" rapor sayısı (bildirim zilindeki bayrak ve Bildirimler
 * sayfasındaki sıralama için). Okunmamış rapor yoksa sunucuya hiç sorulmaz.
 */
export function useImportantReportCount(): number {
  const { counts } = useNotificationCounts();
  const hasUnread = (counts["/reports"] ?? 0) > 0;
  const count = usePolledCount(
    hasUnread ? fetchImportantUnreadCount : noImportant,
    REPORT_EVENTS,
  );
  return hasUnread ? count : 0;
}
