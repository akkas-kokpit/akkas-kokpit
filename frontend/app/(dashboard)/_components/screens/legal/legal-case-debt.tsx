"use client";

import Link from "next/link";

import { useSessionUser } from "@/components/auth/route-guard";
import { moneyLabel } from "@/lib/legal";
import { CUSTOMER_STATUS_LABELS, PAYMENT_METHOD_LABELS, type LegalDebtDetail } from "@/lib/legal-debt";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { DebtStageBadge, deliveryLabel } from "./legal-debt-ui";
import { Info, Panel, Row, dateLabel } from "./legal-ui";

/**
 * Alacak Takibi'nden aktarılan dosyada: ihtar, ödemeler, aşamalar ve iletişim.
 * Bağlı kayıttan okunur; ödeme Alacak Takibi'ne girilince burada da görünür.
 * Notlar ve belgeler aktarılırken dosyanın kendi listelerine kopyalanmıştır.
 */
export function CaseDebtSection({ debt }: { debt: LegalDebtDetail }) {
  const canOpenDebt = hasPermission(useSessionUser(), "legal-debts:view");
  return (
    <section className="flex flex-col gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Alacak Takibi&apos;nden gelen bilgiler</h2>
        {canOpenDebt && (
          <Link href={`/hukuk/alacak/${debt.id}`} className="text-sm font-medium text-primary hover:underline">
            Alacak kaydını aç
          </Link>
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
        <Info
          label="İhtar çekilen tutar"
          value={moneyLabel(debt.noticeAmount)}
          sub={debt.accelerationAmount !== null && `Muacceliyet: ${moneyLabel(debt.accelerationAmount)}`}
        />
        <Info label="İhtar tarihi" value={dateLabel(debt.noticeDate)} />
        <Info label="Gönderildiği tarih" value={dateLabel(debt.noticeSentAt)} />
        <Info label="Tebliğ tarihi" value={deliveryLabel(debt)} />
        <Info
          label="Güncel bakiye"
          value={moneyLabel(debt.balance)}
          sub={debt.balanceDate && `${dateLabel(debt.balanceDate)} itibarıyla`}
        />
        <Info label="Tahsil edilen" value={moneyLabel(debt.collected)} />
        <Info label="Müşteri durumu" value={debt.customerStatus && CUSTOMER_STATUS_LABELS[debt.customerStatus]} />
        <Info label="Tahsilat sorumlusu" value={debt.collector?.name ?? "Belirlenmedi"} />
        <Info label="İletişim" value={debt.contact} />
      </dl>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Aşama geçmişi" empty={false}>
          {[...debt.steps].reverse().map((step) => (
            <Row key={step.id}>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <DebtStageBadge stage={step.stage} />
                <span className="tabular-nums">{step.date ? dateLabel(step.date) : "Tarih girilmedi"}</span>
              </p>
              {step.fileNo && <p className="text-xs text-muted-foreground">Dosya no: {step.fileNo}</p>}
              {step.note && <p className="whitespace-pre-wrap text-sm">{step.note}</p>}
            </Row>
          ))}
        </Panel>
        <Panel title="Ödemeler" empty={!debt.payments.length && "Henüz ödeme girilmedi."}>
          {debt.payments.map((payment) => (
            <Row key={payment.id}>
              <p className="text-sm font-medium tabular-nums">{moneyLabel(payment.amount)}</p>
              <p className="text-xs text-muted-foreground">
                {[dateLabel(payment.date), PAYMENT_METHOD_LABELS[payment.method], payment.note].filter(Boolean).join(" · ")}
              </p>
            </Row>
          ))}
        </Panel>
      </div>
    </section>
  );
}
