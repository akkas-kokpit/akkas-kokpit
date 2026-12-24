"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";

import {
  CASE_TYPE_LABELS,
  OUTCOME_LABELS,
  PARTY_ROLE_LABELS,
  legalDueStatus,
  moneyLabel,
  type LegalCase,
} from "@/lib/legal";
import { todayString } from "@/lib/isg-tracking";
import { cn } from "@/lib/utils";

import {
  CaseStatusBadge,
  DUE_ROW_CLASS,
  DueDate,
  EmptyRow,
  RiskBadge,
  StatusBadge,
  dateLabel,
  tdClass,
  thClass,
  worstStatus,
} from "./legal-ui";

/** Süzülmüş dosya listesi; satıra tıklayınca ayrıntı açılır */
export function LegalCasesTable({ cases, emptyText }: { cases: LegalCase[]; emptyText: string }) {
  const router = useRouter();
  const today = todayString();

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-card">
      <table className="w-full min-w-[1080px] text-sm">
        <thead className="border-b border-border bg-secondary/40">
          <tr>
            <th className={thClass}>Dosya</th>
            <th className={thClass}>Firma</th>
            <th className={thClass}>Karşı taraf</th>
            <th className={thClass}>Avukat</th>
            <th className={thClass}>Durum</th>
            <th className={thClass}>Son durum</th>
            <th className={thClass}>Sonraki duruşma</th>
            <th className={thClass}>Son tarih</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {cases.length === 0 ? (
            <EmptyRow colSpan={8}>{emptyText}</EmptyRow>
          ) : (
            cases.map((item) => {
              const hearing = legalDueStatus(item.nextHearing?.date ?? null, today);
              const deadline = legalDueStatus(item.nextDeadline?.dueDate ?? null, today);
              return (
                <tr
                  key={item.id}
                  onClick={() => router.push(`/hukuk/${item.id}`)}
                  className={cn("cursor-pointer hover:bg-secondary/50", DUE_ROW_CLASS[worstStatus(hearing, deadline)])}
                >
                  <td className={cn(tdClass, "max-w-64")}>
                    <Link
                      href={`/hukuk/${item.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="font-medium text-primary hover:underline"
                    >
                      {item.subject}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {[CASE_TYPE_LABELS[item.type], item.fileNo].filter(Boolean).join(" · ")}
                    </p>
                    {item.court && <p className="text-xs text-muted-foreground">{item.court}</p>}
                    {item.amount !== null && (
                      <p className="text-xs tabular-nums">Değeri: {moneyLabel(item.amount)}</p>
                    )}
                  </td>
                  <td className={tdClass}>
                    <p>{item.company.name}</p>
                    {item.company.parentName && (
                      <p className="text-xs text-muted-foreground">{item.company.parentName}</p>
                    )}
                  </td>
                  <td className={tdClass}>
                    <p>{item.counterparty ?? "—"}</p>
                    {item.partyRole && (
                      <p className="text-xs text-muted-foreground">Biz: {PARTY_ROLE_LABELS[item.partyRole]}</p>
                    )}
                  </td>
                  <td className={cn(tdClass, !item.lawyer && "text-muted-foreground")}>
                    {item.lawyer?.name ?? "Belirlenmedi"}
                  </td>
                  <td className={tdClass}>
                    <div className="flex flex-col items-start gap-1">
                      <CaseStatusBadge status={item.status} />
                      {item.outcome && <span className="text-xs">{OUTCOME_LABELS[item.outcome]}</span>}
                      {item.risk && <RiskBadge risk={item.risk} />}
                    </div>
                  </td>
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
