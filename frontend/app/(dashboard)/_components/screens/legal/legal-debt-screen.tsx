"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, ArrowRightLeft, FileText, Loader2, Pencil, Plus, Trash2, Undo2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PageHeader } from "@/components/ui/page-header";
import { DOCUMENT_TYPE_LABELS, moneyLabel } from "@/lib/legal";
import {
  CUSTOMER_STATUS_LABELS,
  DEBT_RESULT_LABELS,
  DEBT_STAGE_LABELS,
  NOTICE_DELIVERY_LABELS,
  PAYMENT_METHOD_LABELS,
  deleteLegalDebt,
  deleteLegalDebtRecord,
  fetchLegalDebt,
  openLegalDebtDocument,
  uploadLegalDebtDocument,
  type LegalDebtDetail,
} from "@/lib/legal-debt";
import { cn } from "@/lib/utils";

import { buttonClass, primaryButtonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { LegalDebtDialog } from "./legal-debt-dialog";
import { LegalDebtRecordDialog, type DebtRecordTarget } from "./legal-debt-record-dialog";
import { DebtStageBadge, deliveryLabel } from "./legal-debt-ui";
import {
  DocumentUpload,
  Info,
  NoticeBar,
  Panel,
  Row,
  StatusBadge,
  dateLabel,
  iconButtonClass,
  readableError,
  useNotice,
} from "./legal-ui";

const LIST_HREF = "/hukuk?sekme=alacak";

/** Onay bekleyen kaldırma */
type Removal = { kind: "debt" | "steps" | "payments" | "notes" | "documents"; id: number; text: string };

/** Alacak dosyası ayrıntısı: tutarlar, aşama geçmişi, ödemeler, görüşme notları, belgeler */
export function LegalDebtScreen() {
  const { id } = useParams<{ id: string }>();
  return <DebtDetail key={id} id={Number(id)} />;
}

function DebtDetail({ id }: { id: number }) {
  const user = useSessionUser();
  const router = useRouter();
  const canManage = hasPermission(user, "legal-debts:manage");
  // Tahsilat ekibi mahkeme dosyalarını göremez; alacağın avukatı kendi dosyasını görür
  const canOpenCase = hasPermission(user, "legal:view-all") || !hasPermission(user, "legal-debts:view");

  const [debt, setDebt] = useState<LegalDebtDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState<DebtRecordTarget | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { notice, notify, clear } = useNotice();

  useEffect(() => {
    let cancelled = false;
    fetchLegalDebt(id)
      .then((loaded) => !cancelled && setDebt(loaded))
      .catch((error) => !cancelled && setLoadError(readableError(error)));
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  async function confirmRemoval() {
    if (!removal) return;
    setBusy(true);
    try {
      if (removal.kind === "debt") {
        await deleteLegalDebt(removal.id);
        setRemoval(null);
        setBusy(false);
        router.replace(LIST_HREF);
        return;
      }
      setDebt(await deleteLegalDebtRecord(removal.kind, removal.id));
      notify("success", removal.kind === "steps" ? "Son aşama geri alındı." : "Kayıt kaldırıldı.");
    } catch (error) {
      notify("error", readableError(error));
    }
    setRemoval(null);
    setBusy(false);
  }

  const back = (
    <Link href={LIST_HREF} aria-label="Alacak Takibi listesine dön" title="Listeye dön" className={iconButtonClass}>
      <ArrowLeft className="size-4" />
    </Link>
  );

  if (!debt) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title="Alacak dosyası" back={back} />
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-12 text-center text-sm">
          {loadError ? (
            <>
              <p className="text-destructive">{loadError}</p>
              <button
                type="button"
                className={buttonClass}
                onClick={() => {
                  setLoadError(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Yeniden dene
              </button>
            </>
          ) : (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Yükleniyor…
            </p>
          )}
        </div>
      </div>
    );
  }

  const iconButton = (Icon: typeof Pencil, label: string, onClick: () => void) => (
    <button type="button" className={iconButtonClass} aria-label={label} title={label} onClick={onClick}>
      <Icon className="size-3.5" />
    </button>
  );
  const addButton = (next: DebtRecordTarget) =>
    canManage && (
      <button type="button" className={cn(buttonClass, "h-8")} onClick={() => setTarget(next)}>
        <Plus className="size-3.5" aria-hidden />
        Ekle
      </button>
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={debt.debtorName}
        description={`${debt.company.name} alacağı`}
        back={back}
        actions={
          canManage && (
            <>
              <button type="button" className={primaryButtonClass} onClick={() => setTarget({ kind: "steps", record: null })}>
                <ArrowRightLeft className="size-4" aria-hidden />
                Aşama değiştir
              </button>
              <button type="button" className={buttonClass} aria-label="Düzenle" onClick={() => setEditing(true)}>
                <Pencil className="size-4" aria-hidden />
                <span className="hidden sm:inline">Düzenle</span>
              </button>
              <button
                type="button"
                className={buttonClass}
                aria-label="Dosyayı kaldır"
                title="Dosyayı kaldır"
                onClick={() =>
                  setRemoval({
                    kind: "debt",
                    id: debt.id,
                    text: `"${debt.debtorName}" dosyası bütün ödeme, not ve belgeleriyle listeden kalkar. Borç ödendiyse kaldırmayın, "Aşama değiştir" ile kapatın.`,
                  })
                }
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )
        }
      />

      <NoticeBar key={notice?.id} notice={notice} onClose={clear} />

      {debt.caseId !== null && (
        <p className="rounded-xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-900 dark:border-violet-900 dark:bg-violet-950 dark:text-violet-200">
          Bu alacak Hukuki Dosyalar&apos;a aktarıldı. Yeni ödemeyi buraya girin, hukuki dosyada da görünür.{" "}
          {canOpenCase && (
            <Link href={`/hukuk/${debt.caseId}`} className="font-medium underline underline-offset-2">
              Hukuki dosyayı aç
            </Link>
          )}
        </p>
      )}

      <section className="rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <DebtStageBadge stage={debt.stage} />
          {debt.stage === "CLOSED" && (
            <StatusBadge status={debt.result === "COLLECTED" ? "OK" : "NONE"}>
              {debt.result ? DEBT_RESULT_LABELS[debt.result] : "Sonuç girilmedi"}
            </StatusBadge>
          )}
          {debt.customerStatus && (
            <StatusBadge status="NONE">Müşteri: {CUSTOMER_STATUS_LABELS[debt.customerStatus]}</StatusBadge>
          )}
          {debt.noticeDelivery && (
            <StatusBadge status={debt.noticeDelivery === "RETURNED" ? "OVERDUE" : debt.noticeDelivery === "WAITING" ? "SOON" : "OK"}>
              İhtar: {NOTICE_DELIVERY_LABELS[debt.noticeDelivery]}
            </StatusBadge>
          )}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
          <Info
            label="Güncel bakiye"
            value={moneyLabel(debt.balance)}
            sub={debt.balanceDate && `${dateLabel(debt.balanceDate)} itibarıyla`}
          />
          <Info
            label="İhtar çekilen tutar"
            value={moneyLabel(debt.noticeAmount)}
            sub={debt.accelerationAmount !== null ? `Muacceliyet: ${moneyLabel(debt.accelerationAmount)}` : null}
          />
          <Info label="İhtarın gönderildiği tarih" value={dateLabel(debt.noticeSentAt)} />
          <Info label="Tebliğ tarihi" value={deliveryLabel(debt)} />
          <Info label="Tahsil edilen" value={moneyLabel(debt.collected)} />
          <Info label="Alacaklı firma" value={debt.company.name} />
          <Info label="Avukat" value={debt.lawyer?.name ?? "Belirlenmedi"} />
          <Info label="Tahsilat sorumlusu" value={debt.collector?.name ?? "Belirlenmedi"} />
        </dl>
        {debt.contact && (
          <div className="mt-4 border-t border-border pt-4 text-sm">
            <p className="text-xs text-muted-foreground">İletişim</p>
            <p className="whitespace-pre-wrap break-words">{debt.contact}</p>
          </div>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel
          title="Görüşme notları"
          action={addButton({ kind: "notes", record: null })}
          empty={!debt.notes.length && "Henüz not yok."}
        >
          {debt.notes.map((note) => (
            <Row
              key={note.id}
              actions={
                canManage && (
                  <span className="flex shrink-0">
                    {iconButton(Pencil, "Notu düzenle", () => setTarget({ kind: "notes", record: note }))}
                    {iconButton(Trash2, "Notu kaldır", () =>
                      setRemoval({ kind: "notes", id: note.id, text: "Not bu dosyadan kalkar. Ekrandan geri alınamaz." }),
                    )}
                  </span>
                )
              }
            >
              <p className="text-xs text-muted-foreground">{dateLabel(note.date)}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{note.text}</p>
            </Row>
          ))}
        </Panel>

        <div className="flex flex-col gap-4">
          <Panel title="Aşama geçmişi" empty={false}>
            {/* En yeni aşama üstte */}
            {[...debt.steps].reverse().map((step, index) => (
              <Row
                key={step.id}
                actions={
                  canManage && (
                    <span className="flex shrink-0">
                      {iconButton(Pencil, "Aşamayı düzenle", () => setTarget({ kind: "steps", record: step }))}
                      {index === 0 &&
                        debt.steps.length > 1 &&
                        iconButton(Undo2, "Bu aşamayı geri al", () =>
                          setRemoval({
                            kind: "steps",
                            id: step.id,
                            text: `Dosya "${DEBT_STAGE_LABELS[debt.steps.at(-2)!.stage]}" aşamasına döner.${
                              step.stage === "TRANSFERRED"
                                ? " Hukuki Dosyalar'daki dosya silinmez, yalnızca bağlantısı kopar; gerekmiyorsa oradan ayrıca kaldırın."
                                : ""
                            }`,
                          }),
                        )}
                    </span>
                  )
                }
              >
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <DebtStageBadge stage={step.stage} />
                  <span className="tabular-nums">{step.date ? dateLabel(step.date) : "Tarih girilmedi"}</span>
                </p>
                {step.fileNo && <p className="text-xs text-muted-foreground">Dosya no: {step.fileNo}</p>}
                {step.note && <p className="whitespace-pre-wrap text-sm">{step.note}</p>}
              </Row>
            ))}
          </Panel>

          <Panel
            title="Ödemeler"
            action={addButton({ kind: "payments", record: null })}
            empty={!debt.payments.length && "Henüz ödeme girilmedi."}
          >
            {debt.payments.map((payment) => (
              <Row
                key={payment.id}
                actions={
                  canManage && (
                    <span className="flex shrink-0">
                      {iconButton(Pencil, "Ödemeyi düzenle", () => setTarget({ kind: "payments", record: payment }))}
                      {iconButton(Trash2, "Ödemeyi kaldır", () =>
                        setRemoval({
                          kind: "payments",
                          id: payment.id,
                          text: "Ödeme bu dosyadan kalkar. Güncel bakiye değişmez; gerekiyorsa elle düzeltin.",
                        }),
                      )}
                    </span>
                  )
                }
              >
                <p className="text-sm font-medium tabular-nums">{moneyLabel(payment.amount)}</p>
                <p className="text-xs text-muted-foreground">
                  {[dateLabel(payment.date), PAYMENT_METHOD_LABELS[payment.method], payment.note].filter(Boolean).join(" · ")}
                </p>
              </Row>
            ))}
          </Panel>

          <Panel
            title="Belgeler"
            action={
              canManage && (
                <DocumentUpload
                  initialType="NOTICE"
                  upload={(type, file) => uploadLegalDebtDocument(debt.id, type, file)}
                  onUploaded={(next) => {
                    setDebt(next);
                    notify("success", "Belge yüklendi.");
                  }}
                  onError={(message) => notify("error", message)}
                />
              )
            }
            empty={!debt.documents.length && "Henüz belge yok. PDF, Word, JPG ya da PNG; en fazla 10 MB."}
          >
            {debt.documents.map((document) => (
              <Row
                key={document.id}
                actions={
                  canManage &&
                  iconButton(Trash2, "Belgeyi kaldır", () =>
                    setRemoval({ kind: "documents", id: document.id, text: `${document.fileName} bu dosyadan kalkar.` }),
                  )
                }
              >
                <button
                  type="button"
                  onClick={() => openLegalDebtDocument(document).catch((e) => notify("error", readableError(e)))}
                  className="inline-flex max-w-full items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                >
                  <FileText className="size-4 shrink-0" aria-hidden />
                  <span className="truncate">{document.fileName}</span>
                </button>
                <p className="text-xs text-muted-foreground">
                  {DOCUMENT_TYPE_LABELS[document.type]} · {new Date(document.uploadedAt).toLocaleDateString("tr-TR")}
                </p>
              </Row>
            ))}
          </Panel>
        </div>
      </div>

      {target && (
        <LegalDebtRecordDialog
          target={target}
          debt={debt}
          onClose={() => setTarget(null)}
          onSaved={(next, message) => {
            setDebt(next);
            setTarget(null);
            notify("success", message);
          }}
        />
      )}
      {editing && (
        <LegalDebtDialog
          item={debt}
          onClose={() => setEditing(false)}
          onSaved={(next) => {
            setDebt(next);
            setEditing(false);
            notify("success", "Dosya güncellendi.");
          }}
        />
      )}
      <ConfirmDialog
        open={removal !== null}
        title={
          removal?.kind === "steps"
            ? "Son aşama geri alınsın mı?"
            : removal?.kind === "debt"
              ? "Dosya kaldırılsın mı?"
              : "Kayıt kaldırılsın mı?"
        }
        confirmLabel={removal?.kind === "steps" ? "Geri al" : "Kaldır"}
        isBusy={busy}
        onConfirm={() => void confirmRemoval()}
        onCancel={() => setRemoval(null)}
      >
        {removal?.text ?? ""}
      </ConfirmDialog>
    </div>
  );
}
