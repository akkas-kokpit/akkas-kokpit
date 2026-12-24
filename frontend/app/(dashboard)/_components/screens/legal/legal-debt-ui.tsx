"use client";

import { DEBT_STAGE_LABELS, type LegalDebtStage } from "@/lib/legal-debt";

import { Badge } from "@/app/(dashboard)/_components/assets/asset-ui";

const STAGE_CLASS: Record<LegalDebtStage, string> = {
  NOTICE: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  MEDIATION: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  ENFORCEMENT: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  CLOSED: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

export function DebtStageBadge({ stage }: { stage: LegalDebtStage }) {
  return <Badge className={STAGE_CLASS[stage]}>{DEBT_STAGE_LABELS[stage]}</Badge>;
}
