"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";

import {
  CASE_TYPE_LABELS,
  OUTCOME_LABELS,
  PARTY_ROLE_LABELS,
  caseTitle,
  legalDueStatus,
  moneyLabel,
  ownerName,
  type LegalCase,
} from "@/lib/legal";
import { todayString } from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import {
  CaseStatusBadge,
  DUE_ROW_CLASS,
  DueDate,
  EmptyRow,
  FollowStateBadge,
  PASSIVE_ROW_CLASS,
  PassiveBadge,
  RiskBadge,
  StatusBadge,
  dateLabel,
  tdClass,
  thClass,
  worstStatus,
} from "./legal-ui";

/** Süzülmüş dosya listesi; satıra tıklayınca ayrıntı açılır. Hukuki Dosyalar'da son durum ilk sütundur. */
export function LegalCasesTable({
  cases,
  emptyText,
  isPrivate = false,
}: {
  cases: LegalCase[];
  emptyText: string;
  /** Özel Dosyalar: firma yerine dosya muhatabı */
  isPrivate?: boolean;
}) {
  const base = isPrivate ? "/hukuk/ozel" : "/hukuk";
  const router = useRouter();
  const today = todayString();

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[1420px] text-sm">
        <thead className="border-b border-border bg-secondary/40">
          <tr>
            {!isPrivate && <th className={thClass}>Son durum</th>}
            <th className={thClass}>Karşı taraf</th>
            <th className={thClass}>Birim / dosya no</th>
            <th className={thClass}>{isPrivate ? "Dosya muhatabı" : "Firma / müşteri"}</th>
            <th className={thClass}>Avukat</th>
            <th className={thClass}>Durum</th>
            <th className={thClass}>Açılış tarihi</th>
            <th className={thClass}>{isPrivate ? "Dava değeri" : "Dosya borcu"}</th>
            {isPrivate && <th className={thClass}>Son durum</th>}
            <th className={thClass}>Sonraki duruşma</th>
            <th className={thClass}>Son tarih</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {cases.length === 0 ? (
            <EmptyRow colSpan={10}>{emptyText}</EmptyRow>
          ) : (
            cases.map((item) => {
              const hearing = legalDueStatus(item.nextHearing?.date ?? null, today);
              const deadline = legalDueStatus(item.nextDeadline?.dueDate ?? null, today);
              const lastNote = (
                <td className={cn(tdClass, "max-w-56")}>
                  {item.lastNote ? (
                    <>
                      <p className="line-clamp-2" title={item.lastNote.text}>
                        {item.lastNote.text}
                      </p>
                      <p className="text-xs text-muted-foreground">{dateLabel(item.lastNote.date)}</p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
              );
              return (
                <tr
                  key={item.id}
                  onClick={() => router.push(`${base}/${item.id}`)}
                  className={cn(
                    "cursor-pointer",
                    item.isPassive
                      ? PASSIVE_ROW_CLASS
                      : ["hover:bg-secondary/50", DUE_ROW_CLASS[worstStatus(hearing, deadline)]],
                  )}
                >
                  {!isPrivate && lastNote}
                  <td className={cn(tdClass, "min-w-64 max-w-80")}>
                    <Link
                      href={`${base}/${item.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-primary hover:underline"
                    >
                      {caseTitle(item)}
                    </Link>
                    {item.counterparty && item.subject && (
                      <p className="text-xs text-muted-foreground">{item.subject}</p>
                    )}
                    {item.partyRole && (
                      <p className="text-xs text-muted-foreground">Biz: {PARTY_ROLE_LABELS[item.partyRole]}</p>
                    )}
                  </td>
                  <td className={cn(tdClass, "max-w-56")}>
                    <p>{item.court ?? "—"}</p>
                    <p className="text-xs text-muted-foreground">
                      {[CASE_TYPE_LABELS[item.type], item.fileNo].filter(Boolean).join(" · ")}
                    </p>
                  </td>
                  <td className={tdClass}>
                    <p>{ownerName(item)}</p>
                  </td>
                  <td className={cn(tdClass, !item.lawyer && "text-muted-foreground")}>
                    {item.lawyer?.name ?? "Belirlenmedi"}
                  </td>
                  <td className={tdClass}>
                    <div className="flex flex-col items-start gap-1">
                      {item.isPassive && <PassiveBadge />}
                      <CaseStatusBadge status={item.status} />
                      {item.followState && <FollowStateBadge state={item.followState} />}
                      {item.outcome && <span className="text-xs">{OUTCOME_LABELS[item.outcome]}</span>}
                      {item.risk && <RiskBadge risk={item.risk} />}
                    </div>
                  </td>
                  <td className={cn(tdClass, "whitespace-nowrap")}>{dateLabel(item.openedAt)}</td>
                  <td className={cn(tdClass, "whitespace-nowrap tabular-nums")}>
                    <p>{moneyLabel(item.amount)}</p>
                    {item.paidAmount !== null && (
                      <p className="text-xs text-muted-foreground">Yatan: {moneyLabel(item.paidAmount)}</p>
                    )}
                  </td>
                  {isPrivate && lastNote}
                  <td className={tdClass}>
                    <DueDate
                      value={item.nextHearing?.date ?? null}
                      status={hearing}
                      labels={{ OK: "Planlandı", SOON: "Yaklaşıyor" }}
                    />
                    {item.nextHearing?.time && (
                      <p className="mt-0.5 text-xs text-muted-foreground">Saat {item.nextHearing.time}</p>
                    )}
                    {item.hearingsWithoutResult > 0 && (
                      <div className="mt-1">
                        <StatusBadge status="SOON">Sonucu girilmedi</StatusBadge>
                      </div>
                    )}
                  </td>
                  <td className={cn(tdClass, "max-w-48")}>
                    <DueDate
                      value={item.nextDeadline?.dueDate ?? null}
                      status={deadline}
                      labels={{ OK: "Bekliyor", OVERDUE: "Tarihi geçti" }}
                    />
                    {item.nextDeadline && (
                      <p className="mt-0.5 text-xs text-muted-foreground">{item.nextDeadline.title}</p>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}
