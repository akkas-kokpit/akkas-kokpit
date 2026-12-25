"use client";

import { useState } from "react";

import type { KvkExpert, KvkFirm } from "@/lib/kvk";
import { cn } from "@/lib/utils";

import { KvkPill } from "./kvk-board";
import {
  daysText,
  formatKvkDate,
  isOverdue,
  isSoon,
  KVK_BILLING_LABELS,
  KVK_SOON_DAYS,
  KVK_TONES,
  KVK_TRACKING_LABELS,
  matchesKvkSearch,
} from "./kvk-shared";

type FilterKey =
  | "all"
  | "soon"
  | "overdue"
  | "waiting"
  | "problem"
  | "copy"
  | "nodate"
  | "ended";

const FILTERS: {
  key: FilterKey;
  label: string;
  dot: string;
  test: (firm: KvkFirm) => boolean;
}[] = [
  { key: "all", label: "Tümü", dot: "bg-foreground", test: () => true },
  {
    key: "soon",
    label: `${KVK_SOON_DAYS} gün içinde`,
    dot: "bg-amber-500",
    test: isSoon,
  },
  {
    key: "overdue",
    label: "Süresi geçmiş",
    dot: "bg-red-600",
    test: isOverdue,
  },
  {
    key: "waiting",
    label: "Fatura bekliyor",
    dot: "bg-[#0068b5]",
    test: (f) => f.billing === "WAITING",
  },
  {
    key: "problem",
    label: "Sorunlu",
    dot: "bg-red-600",
    test: (f) => f.billing === "PROBLEM" || f.notStarted,
  },
  {
    key: "copy",
    label: "ProKVK aslı eksik",
    dot: "bg-[#e97132]",
    test: (f) => f.prokvkDocument === "COPY",
  },
  {
    key: "nodate",
    label: "Tarihi yok",
    dot: "bg-slate-400",
    test: (f) => f.renewal.date === null,
  },
];

/** Bir uzmanın ilgilenilmesi gereken firmaları (uzman seçiminde yazar) */
const needsAttention = (firm: KvkFirm) =>
  isSoon(firm) || isOverdue(firm) || firm.billing !== "OK" || firm.notStarted;

/** En acil sözleşme en üstte; tarihi olmayanlar en altta */
export function KvkContracts({
  experts,
  firms,
  ended,
  search,
  searchBox,
  onOpen,
  onMove,
}: {
  experts: KvkExpert[];
  firms: KvkFirm[];
  ended: KvkFirm[];
  search: string;
  searchBox: React.ReactNode;
  onOpen: (id: number) => void;
  onMove: (firmIds: number[], expertId: number | null) => void;
}) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [expertId, setExpertId] = useState<number | null | undefined>(
    undefined,
  );
  const [selected, setSelected] = useState<number[]>([]);

  const source = filter === "ended" ? ended : firms;
  const test =
    FILTERS.find((item) => item.key === filter)?.test ?? (() => true);
  const rows = source
    .filter(
      (firm) =>
        test(firm) &&
        (expertId === undefined || firm.expertId === expertId) &&
        (!search || matchesKvkSearch(firm, search)),
    )
    .sort(
      (a, b) =>
        (a.renewal.daysLeft ?? Infinity) - (b.renewal.daysLeft ?? Infinity) ||
        a.displayName.localeCompare(b.displayName, "tr"),
    );
  // Süzgeç değişince görünmeyen firma seçili kalmasın
  const picked = rows
    .filter((firm) => selected.includes(firm.id))
    .map((firm) => firm.id);
  const names = new Map(experts.map((expert) => [expert.id, expert.name]));
  const rail: { id: number | null | undefined; name: string }[] = [
    { id: undefined, name: "Tüm uzmanlar" },
    ...(firms.some((firm) => firm.expertId === null)
      ? [{ id: null, name: "Atanmamış" }]
      : []),
    ...experts.filter((expert) => expert.isActive),
  ];

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-2">
        {FILTERS.map((item) => (
          <KvkPill
            key={item.key}
            active={filter === item.key}
            dot={item.dot}
            label={item.label}
            count={firms.filter(item.test).length}
            onClick={() => setFilter(item.key)}
          />
        ))}
        {ended.length > 0 && (
          <KvkPill
            active={filter === "ended"}
            dot="bg-slate-400"
            label="Hizmeti bitenler"
            count={ended.length}
            onClick={() => setFilter("ended")}
          />
        )}
        <div className="ml-auto flex items-center gap-2">
          <select
            aria-label="Uzman"
            value={String(expertId)}
            onChange={(event) =>
              setExpertId(
                event.target.value === "undefined"
                  ? undefined
                  : event.target.value === "null"
                    ? null
                    : Number(event.target.value),
              )
            }
            className="h-9 max-w-52 rounded-lg border border-input bg-background px-2 text-sm font-medium"
          >
            {rail.map((item) => {
              const attention = firms.filter(
                (firm) => firm.expertId === item.id && needsAttention(firm),
              ).length;
              return (
                <option key={String(item.id)} value={String(item.id)}>
                  {item.name}
                  {attention > 0 && ` (${attention} bekleyen)`}
                </option>
              );
            })}
          </select>
          {searchBox}
        </div>
      </div>

      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-card">
        {picked.length > 0 && (
          <div className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-1 border-b border-border bg-accent px-4 py-1">
            <strong className="flex-1 text-sm font-semibold">
              {picked.length} firma seçildi
            </strong>
            <label className="flex items-center gap-2 text-sm">
              Seçilenleri ver:
              <select
                value=""
                onChange={(event) => {
                  onMove(
                    picked,
                    event.target.value === "none"
                      ? null
                      : Number(event.target.value),
                  );
                  setSelected([]);
                }}
                className="h-8 rounded-lg border border-input bg-background px-2 text-sm"
              >
                <option value="" disabled>
                  Uzman seç
                </option>
                {experts
                  .filter((expert) => expert.isActive)
                  .map((expert) => (
                    <option key={expert.id} value={expert.id}>
                      {expert.name}
                    </option>
                  ))}
                <option value="none">Atamayı kaldır</option>
              </select>
            </label>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
              <tr className="text-xs text-muted-foreground [&>th]:px-2 [&>th]:py-2 [&>th]:font-medium">
                <th scope="col" className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Görünen firmaların hepsini seç"
                    checked={rows.length > 0 && picked.length === rows.length}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked ? rows.map((firm) => firm.id) : [],
                      )
                    }
                    className="size-4 accent-primary"
                  />
                </th>
                <th scope="col">Firma</th>
                <th scope="col">Uzman</th>
                <th scope="col">Takip</th>
                <th scope="col">Durum</th>
                <th scope="col">Yenileme</th>
                <th scope="col">Kalan</th>
                <th scope="col">Uzama</th>
                <th scope="col">Güncel ücret</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((firm) => (
                <tr
                  key={firm.id}
                  className="border-t border-border hover:bg-muted/50 [&>td]:px-2 [&>td]:py-2"
                >
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`${firm.displayName} seç`}
                      checked={selected.includes(firm.id)}
                      onChange={() =>
                        setSelected((list) =>
                          list.includes(firm.id)
                            ? list.filter((id) => id !== firm.id)
                            : [...list, firm.id],
                        )
                      }
                      className="size-4 accent-primary"
                    />
                  </td>
                  <td className="max-w-64">
                    <button
                      type="button"
                      title={firm.name}
                      onClick={() => onOpen(firm.id)}
                      className="block max-w-full cursor-pointer truncate text-left font-semibold hover:underline"
                    >
                      {firm.displayName}
                    </button>
                  </td>
                  <td className="whitespace-nowrap">
                    {firm.expertId ? names.get(firm.expertId) : "Atanmamış"}
                  </td>
                  <td className="whitespace-nowrap">
                    <span
                      aria-hidden
                      className={cn(
                        "mr-1.5 inline-block size-2.5 rounded-full border border-foreground/40",
                        KVK_TONES[firm.tracking].dot,
                      )}
                    />
                    {KVK_TRACKING_LABELS[firm.tracking]}
                  </td>
                  <td>
                    <StatusBadge firm={firm} />
                  </td>
                  <td className="whitespace-nowrap tabular-nums">
                    {formatKvkDate(firm.renewal.date)}
                  </td>
                  <td>
                    <DaysBadge firm={firm} />
                  </td>
                  <td>
                    {firm.autoRenew === null
                      ? "–"
                      : firm.autoRenew
                        ? "Var"
                        : "Yok"}
                  </td>
                  <td
                    className="max-w-52 truncate"
                    title={firm.currentFee ?? undefined}
                  >
                    {firm.currentFee ?? "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              Bu süzgece uyan firma yok.
            </p>
          )}
        </div>
      </section>
    </>
  );
}

function StatusBadge({ firm }: { firm: KvkFirm }) {
  const [label, className] =
    firm.status === "ENDED"
      ? ["Hizmet bitti", "bg-muted text-muted-foreground"]
      : firm.billing === "PROBLEM"
        ? [KVK_BILLING_LABELS.PROBLEM, "bg-red-100 text-red-800"]
        : firm.notStarted
          ? ["Başlanamadı", "bg-slate-200 text-slate-800"]
          : firm.billing === "WAITING"
            ? [KVK_BILLING_LABELS.WAITING, "bg-sky-100 text-sky-900"]
            : firm.inAudit
              ? ["Denetimde", "bg-lime-100 text-lime-900"]
              : ["–", "text-muted-foreground"];
  return (
    <span
      className={cn(
        "rounded-md px-2 py-0.5 text-[13px] font-medium whitespace-nowrap",
        className,
      )}
    >
      {label}
    </span>
  );
}

export function DaysBadge({ firm }: { firm: KvkFirm }) {
  return (
    <span
      className={cn(
        "rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap tabular-nums",
        isOverdue(firm)
          ? "bg-red-100 text-red-800"
          : isSoon(firm)
            ? "bg-warning-muted text-warning"
            : firm.renewal.daysLeft === null && "text-muted-foreground",
      )}
    >
      {daysText(firm.renewal.daysLeft)}
    </span>
  );
}
