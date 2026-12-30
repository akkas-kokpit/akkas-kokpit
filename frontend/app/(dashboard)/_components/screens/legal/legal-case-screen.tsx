"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, ArchiveRestore, ArrowLeft, Check, FileText, Loader2, Pencil, Plus, Trash2, Undo2 } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { PageHeader } from "@/components/ui/page-header";
import { todayString } from "@/lib/isg-tracking";
import {
  CASE_TYPE_LABELS,
  DOCUMENT_TYPE_LABELS,
  EXPENSE_TYPE_LABELS,
  OUTCOME_LABELS,
  PARTY_ROLE_LABELS,
  caseTitle,
  deleteLegalCase,
  deleteLegalRecord,
  fetchLegalCase,
  fetchLegalCases,
  fetchLegalCompanies,
  fetchLegalLawyers,
  fetchLegalPrivateOptions,
  legalDueStatus,
  moneyLabel,
  openLegalDocument,
  ownerName,
  saveLegalRecord,
  setLegalCasePassive,
  uploadLegalDocument,
  type LegalCaseDetail,
  type LegalCompany,
  type LegalDeadline,
  type LegalLawyer,
  type LegalPrivateOptions,
  type LegalRecordKind,
  typedNames,
} from "@/lib/legal";
import { cn } from "@/lib/utils";

import { buttonClass } from "@/app/(dashboard)/_components/assets/asset-ui";
import { ConfirmDialog } from "@/app/(dashboard)/_components/confirm-dialog";
import { hasPermission } from "@/app/(dashboard)/_lib/permissions";

import { CaseDebtSection } from "./legal-case-debt";
import { LegalCaseDialog } from "./legal-case-dialog";
import { LegalRecordDialog, type RecordTarget } from "./legal-record-dialog";
import {
  CaseStatusBadge,
  DocumentUpload,
  DueDate,
  FollowStateBadge,
  Info,
  NoticeBar,
  PassiveBadge,
  Panel,
  RiskBadge,
  Row,
  StatusBadge,
  dateLabel,
  iconButtonClass,
  readableError,
  useNotice,
} from "./legal-ui";


/** Kaldırma onayı bekleyen kayıt */
type Removal = { kind: LegalRecordKind | "documents" | "case"; id: number; label: string };

/** Dosya ayrıntısı: genel bilgiler, son durum, duruşmalar, son tarihler, masraflar, belgeler */
export function LegalCaseScreen({ isPrivate = false }: { isPrivate?: boolean }) {
  const { id } = useParams<{ id: string }>();
  return <CaseDetail key={id} id={Number(id)} isPrivate={isPrivate} />;
}

function CaseDetail({ id, isPrivate }: { id: number; isPrivate: boolean }) {
  const user = useSessionUser();
  const router = useRouter();
  const canManage = hasPermission(user, isPrivate ? "legal-private:manage" : "legal-cases:manage");
  const canManageAll = hasPermission(user, "legal-cases:manage-all");
  const listUrl = `/hukuk?sekme=${isPrivate ? "ozel" : "dosyalar"}`;

  const [item, setItem] = useState<LegalCaseDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [target, setTarget] = useState<RecordTarget | null>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [busy, setBusy] = useState(false);
  /** Düzenleme penceresinin seçenekleri; pencere açılırken yüklenir */
  const [editData, setEditData] = useState<{
    companies?: LegalCompany[];
    lawyers: Pick<LegalLawyer, "id" | "name" | "selectable" | "companyIds">[];
    privateOptions?: LegalPrivateOptions;
    typed: string[];
  } | null>(null);
  const { notice, notify, clear } = useNotice();

  /** "Yeniden dene" her basışta artar */
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchLegalCase(id, isPrivate)
      .then((loaded) => !cancelled && setItem(loaded))
      .catch((error) => !cancelled && setLoadError(readableError(error)));
    return () => {
      cancelled = true;
    };
  }, [id, isPrivate, attempt]);

  function retry() {
    setLoadError(null);
    setAttempt((n) => n + 1);
  }

  async function openEdit() {
    setBusy(true);
    try {
      if (isPrivate) {
        const [privateOptions, cases] = await Promise.all([fetchLegalPrivateOptions(), fetchLegalCases(true)]);
        setEditData({ lawyers: [], privateOptions, typed: typedNames(cases) });
        return;
      }
      const [companies, lawyers, cases] = await Promise.all([
        fetchLegalCompanies(),
        fetchLegalLawyers(),
        fetchLegalCases(),
      ]);
      setEditData({ companies, lawyers, typed: typedNames(cases) });
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemoval() {
    if (!removal) return;
    setBusy(true);
    try {
      if (removal.kind === "case") {
        await deleteLegalCase(removal.id, isPrivate);
        setRemoval(null);
        setBusy(false);
        router.replace(listUrl);
        return;
      }
      setItem(await deleteLegalRecord(removal.kind, removal.id, isPrivate));
      notify("success", "Kayıt kaldırıldı.");
    } catch (error) {
      notify("error", readableError(error));
    }
    setRemoval(null);
    setBusy(false);
  }

  async function togglePassive(current: LegalCaseDetail) {
    setBusy(true);
    try {
      setItem(await setLegalCasePassive(current.id, !current.isPassive, isPrivate));
      notify("success", current.isPassive ? "Dosya yeniden aktif." : "Dosya pasife alındı.");
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleDeadline(deadline: LegalDeadline) {
    setBusy(true);
    try {
      const { id: deadlineId, ...input } = deadline;
      setItem(
        await saveLegalRecord("deadlines", id, deadlineId, { ...input, isCompleted: !deadline.isCompleted }, isPrivate),
      );
    } catch (error) {
      notify("error", readableError(error));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link href={listUrl} aria-label="Hukuk Takip listesine dön" title="Listeye dön" className={iconButtonClass}>
      <ArrowLeft className="size-4" />
    </Link>
  );

  if (!item) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={isPrivate ? "Özel dosya" : "Hukuk dosyası"} back={back} />
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-4 py-12 text-center text-sm">
          {loadError ? (
            <>
              <p className="text-destructive">{loadError}</p>
              <button type="button" className={buttonClass} onClick={retry}>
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

  const today = todayString();
  const total = item.expenses.reduce((sum, e) => sum + e.amount, 0);
  const unpaid = item.expenses.reduce((sum, e) => sum + (e.isPaid ? 0 : e.amount), 0);

  /** Kaydın sağındaki düzenle / kaldır düğmeleri */
  const actions = (edit: RecordTarget, removeId: number, label: string) =>
    canManage && (
      <span className="flex shrink-0">
        <button type="button" className={iconButtonClass} aria-label={`${label} düzenle`} title="Düzenle" onClick={() => setTarget(edit)}>
          <Pencil className="size-3.5" />
        </button>
        <button
          type="button"
          className={iconButtonClass}
          aria-label={`${label} kaldır`}
          title="Kaldır"
          onClick={() => setRemoval({ kind: edit.kind, id: removeId, label })}
        >
          <Trash2 className="size-3.5" />
        </button>
      </span>
    );

  const addButton = (next: RecordTarget) =>
    canManage && (
      <button type="button" className={cn(buttonClass, "h-8")} onClick={() => setTarget(next)}>
        <Plus className="size-3.5" aria-hidden />
        Ekle
      </button>
    );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={caseTitle(item)}
        description={[ownerName(item), CASE_TYPE_LABELS[item.type], item.fileNo].filter(Boolean).join(" · ")}
        back={back}
        actions={
          canManage && (
            <>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => void togglePassive(item)}>
                {item.isPassive ? (
                  <ArchiveRestore className="size-4" aria-hidden />
                ) : (
                  <Archive className="size-4" aria-hidden />
                )}
                {item.isPassive ? "Yeniden aktif yap" : "Pasife al"}
              </button>
              <button type="button" className={buttonClass} disabled={busy} onClick={() => void openEdit()}>
                <Pencil className="size-4" aria-hidden />
                <span className="hidden sm:inline">Düzenle</span>
              </button>
              <button
                type="button"
                className={buttonClass}
                disabled={busy}
                aria-label="Dosyayı kaldır"
                title="Dosyayı kaldır"
                onClick={() => setRemoval({ kind: "case", id: item.id, label: caseTitle(item) })}
              >
                <Trash2 className="size-4" aria-hidden />
              </button>
            </>
          )
        }
      />

      <NoticeBar key={notice?.id} notice={notice} onClose={clear} />

      <section
        className={cn("rounded-xl border border-border p-4 sm:p-5", item.isPassive ? "bg-zinc-200 dark:bg-zinc-800" : "bg-card")}
      >
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {item.isPassive && <PassiveBadge />}
          <CaseStatusBadge status={item.status} />
          {item.followState && <FollowStateBadge state={item.followState} />}
          {item.outcome && <StatusBadge status="NONE">Sonuç: {OUTCOME_LABELS[item.outcome]}</StatusBadge>}
          {item.risk && <RiskBadge risk={item.risk} />}
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm lg:grid-cols-4">
          <Info label={isPrivate ? "Dosya muhatabı" : item.company ? "Firma" : "Müşteri"} value={ownerName(item)} />
          <Info label="Avukat / hukuk bürosu" value={item.lawyer?.name ?? "Belirlenmedi"} />
          <Info label="Birim" value={item.court} />
          <Info label="Dosya / esas no" value={item.fileNo} sub={item.decisionNo && `Karar: ${item.decisionNo}`} />
          <Info label={isPrivate ? "Karşı taraf" : "Borçlu / karşı taraf"} value={item.counterparty} sub={item.counterpartyLawyer && `Vekili: ${item.counterpartyLawyer}`} />
          <Info label="Tarafımız" value={item.partyRole && PARTY_ROLE_LABELS[item.partyRole]} />
          <Info label="Açılış tarihi" value={dateLabel(item.openedAt)} />
          <Info
            label={isPrivate ? "Dava değeri" : "Dosya borcu / dava değeri"}
            value={moneyLabel(item.amount)}
            sub={
              item.paidAmount !== null &&
              `Yatan: ${moneyLabel(item.paidAmount)}${item.paidAt ? ` (${dateLabel(item.paidAt)})` : ""}`
            }
          />
          {item.counterparty && item.subject && <Info label="Konu" value={item.subject} />}
        </dl>
        {item.description && (
          <p className="mt-4 whitespace-pre-wrap border-t border-border pt-4 text-sm">{item.description}</p>
        )}
      </section>

      {item.debt && <CaseDebtSection debt={item.debt} />}

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Panel title="Son durum" action={addButton({ kind: "notes", record: null })} empty={!item.notes.length && "Henüz not yok."}>
          {item.notes.map((note) => (
            <Row key={note.id} actions={actions({ kind: "notes", record: note }, note.id, "Not")}>
              <p className="text-xs text-muted-foreground">{dateLabel(note.date)}</p>
              <p className="whitespace-pre-wrap text-sm">{note.text}</p>
            </Row>
          ))}
        </Panel>

        <Panel
          title="Duruşmalar"
          action={addButton({ kind: "hearings", record: null })}
          empty={!item.hearings.length && "Henüz duruşma yok."}
        >
          {/* En yeni duruşma üstte */}
          {[...item.hearings].reverse().map((hearing) => {
            const past = hearing.date < today;
            return (
              <Row key={hearing.id} actions={actions({ kind: "hearings", record: hearing }, hearing.id, "Duruşma")}>
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium tabular-nums">
                  {[dateLabel(hearing.date), hearing.time].filter(Boolean).join(" ")}
                  {!hearing.result &&
                    (past ? (
                      <StatusBadge status="SOON">Sonucu girilmedi</StatusBadge>
                    ) : (
                      <StatusBadge status={legalDueStatus(hearing.date, today)}>
                        {legalDueStatus(hearing.date, today) === "SOON" ? "Yaklaşıyor" : "Planlandı"}
                      </StatusBadge>
                    ))}
                </p>
                {hearing.room && <p className="text-xs text-muted-foreground">Salon: {hearing.room}</p>}
                {hearing.result && <p className="whitespace-pre-wrap text-sm">{hearing.result}</p>}
              </Row>
            );
          })}
        </Panel>

        <Panel
          title="Son tarihler"
          action={addButton({ kind: "deadlines", record: null })}
          empty={!item.deadlines.length && "Henüz son tarih yok."}
        >
          {[...item.deadlines]
            .sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted))
            .map((deadline) => (
              <Row
                key={deadline.id}
                actions={
                  canManage && (
                    <span className="flex shrink-0">
                      <button
                        type="button"
                        className={iconButtonClass}
                        disabled={busy}
                        aria-label={deadline.isCompleted ? "Yeniden aç" : "Tamamlandı yap"}
                        title={deadline.isCompleted ? "Yeniden aç" : "Tamamlandı yap"}
                        onClick={() => void toggleDeadline(deadline)}
                      >
                        {deadline.isCompleted ? <Undo2 className="size-3.5" /> : <Check className="size-3.5" />}
                      </button>
                      {actions({ kind: "deadlines", record: deadline }, deadline.id, "Son tarih")}
                    </span>
                  )
                }
              >
                <p className={cn("text-sm font-medium", deadline.isCompleted && "text-muted-foreground line-through")}>
                  {deadline.title}
                </p>
                {deadline.isCompleted ? (
                  <p className="text-xs text-muted-foreground">{dateLabel(deadline.dueDate)} · Tamamlandı</p>
                ) : (
                  <DueDate
                    value={deadline.dueDate}
                    status={legalDueStatus(deadline.dueDate, today)}
                    labels={{ OK: "Bekliyor", OVERDUE: "Tarihi geçti" }}
                  />
                )}
                {deadline.note && <p className="whitespace-pre-wrap text-xs text-muted-foreground">{deadline.note}</p>}
              </Row>
            ))}
        </Panel>

        <Panel
          title="Masraflar"
          action={addButton({ kind: "expenses", record: null })}
          empty={!item.expenses.length && "Henüz masraf yok."}
          footer={
            item.expenses.length > 0 && (
              <p className="flex flex-wrap justify-between gap-2 text-sm">
                <span>
                  Toplam <strong className="tabular-nums">{moneyLabel(total)}</strong>
                </span>
                <span className="text-muted-foreground">
                  Ödenmedi <span className="tabular-nums">{moneyLabel(unpaid)}</span>
                </span>
              </p>
            )
          }
        >
          {item.expenses.map((expense) => (
            <Row key={expense.id} actions={actions({ kind: "expenses", record: expense }, expense.id, "Masraf")}>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{EXPENSE_TYPE_LABELS[expense.type]}</span>
                <span className="tabular-nums">{moneyLabel(expense.amount)}</span>
                <StatusBadge status={expense.isPaid ? "OK" : "SOON"}>{expense.isPaid ? "Ödendi" : "Ödenmedi"}</StatusBadge>
              </p>
              <p className="text-xs text-muted-foreground">
                {[dateLabel(expense.date), expense.note].filter(Boolean).join(" · ")}
              </p>
            </Row>
          ))}
        </Panel>

        <Panel
          title="Belgeler"
          className="lg:col-span-2"
          action={
            canManage && (
              <DocumentUpload
                upload={(type, file) => uploadLegalDocument(item.id, type, file, isPrivate)}
                onUploaded={(next) => {
                  setItem(next);
                  notify("success", "Belge yüklendi.");
                }}
                onError={(message) => notify("error", message)}
              />
            )
          }
          empty={!item.documents.length && "Henüz belge yok. PDF, Word, JPG ya da PNG; en fazla 10 MB."}
        >
          {item.documents.map((document) => (
            <Row
              key={document.id}
              actions={
                canManage && (
                  <button
                    type="button"
                    className={iconButtonClass}
                    aria-label={`${document.fileName} kaldır`}
                    title="Kaldır"
                    onClick={() => setRemoval({ kind: "documents", id: document.id, label: document.fileName })}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                )
              }
            >
              <button
                type="button"
                onClick={() => openLegalDocument(document, isPrivate).catch((e) => notify("error", readableError(e)))}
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

      {target && (
        <LegalRecordDialog
          target={target}
          caseId={item.id}
          isPrivate={isPrivate}
          onClose={() => setTarget(null)}
          onSaved={(next, message) => {
            setItem(next);
            setTarget(null);
            notify("success", message);
          }}
        />
      )}

      {editData && (
        <LegalCaseDialog
          item={item}
          {...editData}
          lockedLawyerId={isPrivate || canManageAll ? undefined : (item.lawyer?.id ?? null)}
          onClose={() => setEditData(null)}
          onSaved={(next) => {
            setItem(next);
            setEditData(null);
            notify("success", "Dosya güncellendi.");
          }}
        />
      )}

      <ConfirmDialog
        open={removal !== null}
        title={removal?.kind === "case" ? "Dosya kaldırılsın mı?" : "Kayıt kaldırılsın mı?"}
        confirmLabel="Kaldır"
        isBusy={busy}
        onConfirm={() => void confirmRemoval()}
        onCancel={() => setRemoval(null)}
      >
        {removal?.kind === "case"
          ? `"${removal.label}" dosyası bütün duruşma, masraf ve belgeleriyle listeden kalkar. Ekrandan geri alınamaz.`
          : `${removal?.label ?? ""} bu dosyadan kalkar. Ekrandan geri alınamaz.`}
      </ConfirmDialog>
    </div>
  );
}
