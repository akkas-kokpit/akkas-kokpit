"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlarmClock,
  CircleAlert,
  CircleCheckBig,
  Download,
  Inbox,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  UserCheck,
  UserX,
  type LucideIcon,
} from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { EmptyRow, Pagination, paginate, Th } from "@/components/data-table";
import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  downloadRequestsExcel,
  dueInfo,
  DUE_TONE_STYLES,
  fetchRequestPeople,
  fetchRequests,
  formatDate,
  formatDateTime,
  formatRelative,
  isOpenStatus,
  personName,
  REQUEST_STATUSES,
  REQUESTS_CHANGED_EVENT,
  type RequestListItem,
  type RequestPerson,
  type RequestStatus,
  type RequestView,
} from "@/lib/requests";
import { cn } from "@/lib/utils";

import { NewRequestPanel } from "./requests/new-request-panel";
import { StatusBadge, UrgentBadge } from "./requests/request-ui";

const PAGE_SIZE = 20;

type StatusFilter = "open" | "all" | "overdue" | "unassigned" | RequestStatus;

const STATUS_FILTERS: { value: StatusFilter; label: string; managerOnly?: boolean }[] = [
  { value: "open", label: "Açık olanlar" },
  { value: "all", label: "Tüm durumlar" },
  ...REQUEST_STATUSES.map((item) => ({ value: item.value as StatusFilter, label: item.label })),
  { value: "unassigned", label: "Atanmamışlar", managerOnly: true },
  { value: "overdue", label: "Hedefi geçenler", managerOnly: true },
];

/**
 * Talepler. Çalışan iki sekme görür: açtığı talepler ve kendisine gelenler.
 * "Talepleri yönet" yetkisi olanlar ayrıca tüm talepleri, atanmamış ve
 * hedef süresi geçmiş talepleri görür, Excel'e aktarır.
 */
export function RequestsScreen() {
  const user = useSessionUser();
  const router = useRouter();
  const { toasts, showToast, dismissToast } = useToasts();

  const [requests, setRequests] = useState<RequestListItem[] | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [people, setPeople] = useState<RequestPerson[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [view, setView] = useState<RequestView | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [page, setPage] = useState(1);
  const [showNew, setShowNew] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    try {
      const data = await fetchRequests("all");
      setRequests(data.requests);
      setCanManage(data.canManage);
      setNow(Date.now());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Talepler yüklenemedi.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    fetchRequestPeople()
      .then(setPeople)
      .catch(() => setPeople([]));

    const reload = () => void load();
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    window.addEventListener(REQUESTS_CHANGED_EVENT, reload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(REQUESTS_CHANGED_EVENT, reload);
    };
  }, [load]);

  const all = useMemo(() => requests ?? [], [requests]);

  const byView = useMemo(
    () => ({
      all,
      mine: all.filter((item) => item.requester.id === user.id),
      // Bana gelenler: şu an bende olan talepler
      assigned: all.filter((item) => item.assignee?.id === user.id),
    }),
    [all, user.id],
  );

  const openAssignedCount = byView.assigned.filter((item) => isOpenStatus(item.status)).length;

  /**
   * İlk açılış: yönetici tüm talepleri görür; diğerleri önce kendisine gelen
   * açık talepleri (varsa), yoksa kendi açtıklarını. Sekme seçilince o kalır.
   */
  const activeView: RequestView =
    view ?? (canManage ? "all" : openAssignedCount > 0 ? "assigned" : "mine");

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    return byView[activeView]
      .filter((item) => {
        if (status === "open" && !isOpenStatus(item.status)) return false;
        if (status === "overdue" && !item.isOverdue) return false;
        if (status === "unassigned" && (item.assignee || !isOpenStatus(item.status))) return false;
        if (!["open", "all", "overdue", "unassigned"].includes(status) && item.status !== status)
          return false;
        if (!q) return true;
        return [item.number, item.title, item.excerpt, personName(item.requester), item.assignee ? personName(item.assignee) : ""]
          .join(" ")
          .toLocaleLowerCase("tr-TR")
          .includes(q);
      })
      .sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
  }, [byView, activeView, status, query]);

  const { pageRows, pageCount, currentPage, pageStart } = paginate(visible, page, PAGE_SIZE);

  const monthKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(now).slice(0, 7);
  const solvedThisMonth = (list: RequestListItem[]) =>
    list.filter(
      (item) =>
        item.status === "DONE" &&
        item.closedAt !== null &&
        new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" })
          .format(new Date(item.closedAt))
          .startsWith(monthKey),
    ).length;

  /** Karta basınca ilgili sekme ve süzgeç açılır */
  function showCard(nextView: RequestView, nextStatus: StatusFilter) {
    setView(nextView);
    setStatus(nextStatus);
    setQuery("");
    setPage(1);
  }

  const cards: {
    key: string;
    icon: LucideIcon;
    tone: keyof typeof CARD_TONES;
    label: string;
    value: number;
    hint: string;
    view: RequestView;
    status: StatusFilter;
  }[] = canManage
    ? [
        {
          key: "open",
          icon: Inbox,
          tone: "sky",
          label: "Açık talepler",
          value: all.filter((item) => isOpenStatus(item.status)).length,
          hint: "Yeni ve işlemde olanlar",
          view: "all",
          status: "open",
        },
        {
          key: "unassigned",
          icon: UserX,
          tone: "amber",
          label: "Atanmamış",
          value: all.filter((item) => !item.assignee && isOpenStatus(item.status)).length,
          hint: "Yönlendirilmeyi bekliyor",
          view: "all",
          status: "unassigned",
        },
        {
          key: "overdue",
          icon: AlarmClock,
          tone: "red",
          label: "Hedef süresi geçen",
          value: all.filter((item) => item.isOverdue).length,
          hint: "Öncelikli ele alınmalı",
          view: "all",
          status: "overdue",
        },
        {
          key: "done",
          icon: CircleCheckBig,
          tone: "emerald",
          label: "Bu ay çözülen",
          value: solvedThisMonth(all),
          hint: new Date(now).toLocaleDateString("tr-TR", { month: "long", year: "numeric" }),
          view: "all",
          status: "DONE",
        },
      ]
    : [
        {
          key: "mine",
          icon: Inbox,
          tone: "sky",
          label: "Açık taleplerim",
          value: byView.mine.filter((item) => isOpenStatus(item.status)).length,
          hint: "Sonuç bekleyenler",
          view: "mine",
          status: "open",
        },
        {
          key: "assigned",
          icon: UserCheck,
          tone: "amber",
          label: "Bana gelenler",
          value: openAssignedCount,
          hint: "İlgilenmen gerekenler",
          view: "assigned",
          status: "open",
        },
        {
          key: "done",
          icon: CircleCheckBig,
          tone: "emerald",
          label: "Bu ay çözülen",
          value: solvedThisMonth(byView.mine),
          hint: "Açtığın taleplerden",
          view: "mine",
          status: "DONE",
        },
      ];

  const tabs: { value: RequestView; label: string; count: number; highlight?: boolean }[] = [
    { value: "mine", label: "Taleplerim", count: byView.mine.length },
    { value: "assigned", label: "Bana gelenler", count: openAssignedCount, highlight: openAssignedCount > 0 },
    ...(canManage ? [{ value: "all" as const, label: "Tüm talepler", count: all.length }] : []),
  ];

  const showDue = canManage || activeView === "assigned";
  /** Taleplerim'de talep eden hep benim; Bana gelenler'de talep hep bende */
  const showRequester = activeView !== "mine";
  const showAssignee = activeView !== "assigned";
  const columnCount = 3 + Number(showDue) + Number(showRequester) + Number(showAssignee);

  return (
    <div className="flex flex-col gap-6">
      <Toaster toasts={toasts} onDismiss={dismissToast} />
      {showNew && (
        <NewRequestPanel people={people} onClose={() => setShowNew(false)} onCreated={() => void load()} />
      )}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6">
        <div className="flex flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Yazılım Talepleri</h1>
          <p className="text-sm text-muted-foreground">
            İhtiyacınızı ilgili kişiye iletin, durumunu buradan takip edin.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button
              variant="outline"
              className="h-10 px-3.5"
              onClick={() =>
                void downloadRequestsExcel(activeView).catch((err) =>
                  showToast({ kind: "error", title: err instanceof Error ? err.message : "Excel indirilemedi." }),
                )
              }
            >
              <Download aria-hidden />
              Excel&apos;e aktar
            </Button>
          )}
          <Button className="h-10 px-4 font-semibold" onClick={() => setShowNew(true)}>
            <Plus aria-hidden />
            Yeni talep
          </Button>
        </div>
      </header>

      {error && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      {/* Özet kartları */}
      <section
        aria-label="Özet"
        className={cn("grid gap-2 sm:gap-3", canManage ? "sm:grid-cols-2 xl:grid-cols-4" : "sm:grid-cols-3")}
      >
        {cards.map((card) => {
          const active = activeView === card.view && status === card.status && query === "";
          return (
            <button
              key={card.key}
              type="button"
              aria-pressed={active}
              onClick={() => showCard(card.view, card.status)}
              className={cn(
                "flex items-center gap-3 rounded-2xl border bg-card px-3.5 py-3 text-left transition sm:items-start sm:p-4 hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                active ? "border-teal-500 ring-1 ring-teal-500/40" : "border-border",
              )}
            >
              <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl sm:size-10", CARD_TONES[card.tone])}>
                <card.icon className="size-5" aria-hidden />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
                <span className="hidden truncate text-xl font-semibold tabular-nums sm:block">
                  {requests ? card.value : "…"}
                </span>
                <span className="truncate text-xs text-muted-foreground">{card.hint}</span>
              </span>
              {/* Telefonda sayı sağda durur */}
              <span className="text-xl font-semibold tabular-nums sm:hidden">{requests ? card.value : "…"}</span>
            </button>
          );
        })}
      </section>

      <section className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 sm:px-5">
          <div
            role="tablist"
            aria-label="Görünüm"
            className="flex max-w-full gap-x-5 overflow-x-auto overflow-y-hidden whitespace-nowrap [scrollbar-width:none] sm:gap-x-6 [&::-webkit-scrollbar]:hidden"
          >
            {tabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={activeView === tab.value}
                onClick={() => {
                  setView(tab.value);
                  setPage(1);
                }}
                className={cn(
                  "flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-0.5 text-sm transition-colors",
                  activeView === tab.value
                    ? "border-primary font-semibold text-foreground"
                    : "border-transparent font-medium text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 py-0.5 text-center text-[11px] font-semibold tabular-nums",
                    tab.highlight ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground",
                  )}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 pb-3 sm:w-auto sm:py-2.5">
            <label className="flex h-9 w-full items-center gap-2 sm:w-56 rounded-lg border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-ring">
              <Search className="size-4 text-muted-foreground" aria-hidden />
              <span className="sr-only">Talep ara</span>
              <input
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Ara…"
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </label>
            <select
              aria-label="Durum"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as StatusFilter);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {STATUS_FILTERS.filter((item) => canManage || !item.managerOnly).map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Telefon ve tablet: alt alta satırlar */}
        <ul className="divide-y divide-secondary lg:hidden">
          {!requests ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">Yükleniyor…</li>
          ) : visible.length === 0 ? (
            <li className="px-4 py-10 text-center text-sm text-muted-foreground">
              {byView[activeView].length === 0
                ? activeView === "assigned"
                  ? "Size gelen bir talep yok."
                  : "Henüz talep yok."
                : "Bu süzgece uygun talep yok."}
            </li>
          ) : (
            pageRows.map((item) => {
              const due = dueInfo(item, now);
              return (
                <li key={item.id}>
                  <Link href={`/talepler/${item.id}`} className="flex flex-col gap-1 px-4 py-3 active:bg-secondary/60">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-[13px] font-medium">
                        {item.title}
                        {item.unreadReplies > 0 && <NewRepliesBadge count={item.unreadReplies} />}
                      </span>
                      <StatusBadge status={item.status} className="shrink-0" />
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                      <UrgentBadge priority={item.priority} />
                      <span>
                        {activeView === "mine"
                          ? `Kimde: ${item.assignee ? personName(item.assignee) : "Yönlendirilecek"}`
                          : `Talep eden: ${personName(item.requester)}`}
                      </span>
                      <span>· {formatRelative(item.lastActivityAt, now)}</span>
                      {showDue && isOpenStatus(item.status) && (
                        <span className={DUE_TONE_STYLES[due.tone]}>· {due.label}</span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })
          )}
        </ul>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[680px] text-[13px]">
            <thead className="text-left text-[11px] tracking-wide text-subtle uppercase">
              <tr>
                <Th className="bg-secondary/50 px-4 py-2.5 sm:pl-5">Talep</Th>
                {showRequester && <Th className="bg-secondary/50 px-3 py-2.5">Talep eden</Th>}
                {showAssignee && <Th className="bg-secondary/50 px-3 py-2.5">Kimde</Th>}
                <Th className="bg-secondary/50 px-3 py-2.5">Durum</Th>
                {showDue && <Th className="bg-secondary/50 px-3 py-2.5">Hedef</Th>}
                <Th className="hidden bg-secondary/50 px-3 py-2.5 pr-5 xl:table-cell">Son hareket</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-secondary">
              {!requests ? (
                <EmptyRow colSpan={columnCount}>Yükleniyor…</EmptyRow>
              ) : byView[activeView].length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-6 py-10">
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <Inbox className="size-7 text-muted-foreground" aria-hidden />
                      <p className="text-sm text-muted-foreground">
                        {activeView === "assigned"
                          ? "Size gelen bir talep yok."
                          : activeView === "mine"
                            ? "Henüz talep açmadınız. Yukarıdaki “Yeni talep” ile oluşturabilirsiniz."
                            : "Henüz talep yok."}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : visible.length === 0 ? (
                <EmptyRow colSpan={columnCount}>
                  Bu süzgece uygun talep yok.{" "}
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setStatus("all");
                    }}
                    className="font-semibold text-primary hover:underline"
                  >
                    Hepsini göster
                  </button>
                </EmptyRow>
              ) : (
                pageRows.map((item) => {
                  const due = dueInfo(item, now);
                  return (
                    <tr
                      key={item.id}
                      onClick={() => router.push(`/talepler/${item.id}`)}
                      className="cursor-pointer transition-colors hover:bg-secondary/60"
                    >
                      <td className="max-w-[420px] px-4 py-2 sm:pl-5">
                        <span className="flex items-center gap-2">
                          <Link
                            href={`/talepler/${item.id}`}
                            onClick={(event) => event.stopPropagation()}
                            title={item.excerpt}
                            className="truncate font-medium text-foreground hover:text-primary hover:underline"
                          >
                            {item.title}
                          </Link>
                          {item.unreadReplies > 0 && <NewRepliesBadge count={item.unreadReplies} />}
                          <UrgentBadge priority={item.priority} />
                        </span>
                        <p className="flex flex-wrap gap-x-3 text-[11px] text-subtle">
                          <span className="font-mono">{item.number}</span>
                          <span title={formatDateTime(item.createdAt)}>{formatDate(item.createdAt)}</span>
                          {item.commentCount > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <MessageSquare className="size-3" aria-hidden />
                              {item.commentCount}
                            </span>
                          )}
                          {item.attachmentCount > 0 && (
                            <span className="inline-flex items-center gap-1">
                              <Paperclip className="size-3" aria-hidden />
                              {item.attachmentCount}
                            </span>
                          )}
                        </p>
                      </td>
                      {showRequester && (
                        <td className="px-3 py-2 whitespace-nowrap" title={item.requester.subtitle ?? undefined}>
                          {personName(item.requester)}
                        </td>
                      )}
                      {showAssignee && (
                        <td className="px-3 py-2 whitespace-nowrap">
                          {item.assignee ? (
                            personName(item.assignee)
                          ) : (
                            <span className="text-muted-foreground">Yönlendirilecek</span>
                          )}
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <StatusBadge status={item.status} />
                      </td>
                      {showDue && (
                        <td className="px-3 py-2 whitespace-nowrap" title={formatDateTime(item.dueAt)}>
                          <span className={cn("text-xs", DUE_TONE_STYLES[due.tone])}>{due.label}</span>
                        </td>
                      )}
                      <td className="hidden px-3 py-2 pr-5 whitespace-nowrap text-xs text-muted-foreground xl:table-cell" title={formatDateTime(item.lastActivityAt)}>
                        {formatRelative(item.lastActivityAt, now)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {visible.length > 0 && (
          <Pagination
            page={currentPage}
            pageCount={pageCount}
            from={pageStart + 1}
            to={pageStart + pageRows.length}
            total={visible.length}
            unit="talep"
            onChange={setPage}
          />
        )}
      </section>
    </div>
  );
}

const CARD_TONES = {
  sky: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "bg-red-500/10 text-red-700 dark:text-red-300",
  emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
} as const;

/** Talebi en son açtığımdan sonra gelen yanıtlar */
function NewRepliesBadge({ count }: { count: number }) {
  return (
    <span
      className="ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-500 px-1.5 py-px align-middle text-[10px] font-semibold text-white"
      title={`${count} yeni yanıt`}
    >
      {count > 1 ? `${count} yeni yanıt` : "Yeni yanıt"}
    </span>
  );
}
