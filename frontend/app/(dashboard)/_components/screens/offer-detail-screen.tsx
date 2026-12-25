"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  CircleAlert,
  Download,
  FilePlus2,
  Mail,
  MessageCircle,
  Pencil,
} from "lucide-react";

import { Toaster, useToasts } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { tidyAddress } from "@/lib/company-title";
import {
  deactivateOffer,
  DEACTIVATION_REASONS,
  downloadOfferExtra,
  downloadOfferFile,
  fetchOffer,
  formatDateTime,
  formatDay,
  formatPrice,
  notifyOffersChanged,
  OFFER_EVENT_LABELS,
  priceUnitLabel,
  reactivateOffer,
  type DeactivationReason,
  type OfferDetail,
  type OfferDocument,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { ConfirmDialog } from "../confirm-dialog";
import { ContractPanel } from "./offers/contract-panel";
import { OfferFormPanel } from "./offers/offer-form-panel";
import { OfferStatusBadge } from "./offers/offer-ui";
import { EmailPanel, WhatsappPanel } from "./offers/send-panels";

type Panel =
  | { kind: "edit" }
  | { kind: "contract" }
  | { kind: "email"; document: OfferDocument }
  | { kind: "whatsapp"; document: OfferDocument };

const EVENT_DOTS: Partial<Record<string, string>> = {
  EMAILED: "bg-sky-500",
  WHATSAPP_SHARED: "bg-emerald-600",
  CONTRACT_CREATED: "bg-teal-600",
  CONTRACT_UPDATED: "bg-teal-600",
  DEACTIVATED: "bg-amber-500",
  REACTIVATED: "bg-slate-500",
};

const todayInIstanbul = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul" }).format(new Date());

/** Teklif sayfası: bilgiler, indirme, gönderim, sözleşme ve geçmiş */
export function OfferDetailScreen() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  const { toasts, showToast, dismissToast } = useToasts();

  const [offer, setOffer] = useState<OfferDetail | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Pasife alma / aktif yapma
  const [dialog, setDialog] = useState<"deactivate" | "reactivate" | null>(null);
  const [reason, setReason] = useState<DeactivationReason | "">("");
  const [note, setNote] = useState("");
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    try {
      setOffer(await fetchOffer(id));
      setLoadError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setNotFound(true);
      else setLoadError(err instanceof Error ? err.message : "Teklif yüklenemedi.");
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  /** Panelden dönen güncel teklif */
  function updated(next: OfferDetail, message: string) {
    setOffer(next);
    setPanel(null);
    notifyOffersChanged();
    showToast({ kind: "success", title: message });
  }

  async function download(document: OfferDocument, format: "docx" | "pdf") {
    const key = `${document}-${format}`;
    setBusy(key);
    try {
      await downloadOfferFile(id, document, format);
      void load();
    } catch (err) {
      showToast({ kind: "error", title: err instanceof Error ? err.message : "Dosya indirilemedi." });
    } finally {
      setBusy(null);
    }
  }

  function openDeactivate() {
    setReason("");
    setNote("");
    setReasonError(null);
    setDialog("deactivate");
  }

  async function confirmToggle() {
    if (dialog === "deactivate") {
      if (!reason) return setReasonError("Pasife alma gerekçesini seçin.");
      if (reason === "Diğer" && !note.trim()) return setReasonError("Gerekçeyi kısaca yazın.");
    }
    setToggling(true);
    try {
      const next =
        dialog === "deactivate"
          ? await deactivateOffer(id, { reason: reason as DeactivationReason, note: note.trim() || null })
          : await reactivateOffer(id);
      setDialog(null);
      updated(next, dialog === "deactivate" ? "Teklif pasife alındı." : "Teklif aktif yapıldı.");
    } catch (err) {
      setDialog(null);
      showToast({ kind: "error", title: err instanceof Error ? err.message : "İşlem yapılamadı." });
    } finally {
      setToggling(false);
    }
  }

  if (notFound) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center">
        <p className="text-sm text-muted-foreground">Teklif bulunamadı ya da görüntüleme yetkiniz yok.</p>
        <Link href="/teklifler" className="text-sm font-semibold text-primary hover:underline">
          Tekliflere dön
        </Link>
      </div>
    );
  }

  if (!offer) {
    return (
      <div className="rounded-2xl border border-border bg-card px-6 py-16 text-center text-sm text-muted-foreground">
        {loadError ?? "Yükleniyor…"}
      </div>
    );
  }

  const actionClass = "h-9 px-3";

  /** İndir / e-posta / WhatsApp düğmeleri (teklif ve sözleşme için aynı) */
  const documentActions = (document: OfferDocument) => (
    <>
      <Button
        variant="outline"
        className={actionClass}
        disabled={busy !== null}
        onClick={() => void download(document, "docx")}
      >
        <Download aria-hidden />
        {busy === `${document}-docx` ? "İndiriliyor…" : "Word indir"}
      </Button>
      <Button
        variant="outline"
        className={actionClass}
        disabled={busy !== null}
        onClick={() => void download(document, "pdf")}
      >
        <Download aria-hidden />
        {busy === `${document}-pdf` ? "Hazırlanıyor…" : "PDF indir"}
      </Button>
      {offer.isActive && (
        <>
          <Button className={cn(actionClass, "font-semibold")} onClick={() => setPanel({ kind: "email", document })}>
            <Mail aria-hidden />
            E-postayla gönder
          </Button>
          <Button
            variant="outline"
            className={cn(actionClass, "border-emerald-700/40 font-semibold text-emerald-800 dark:text-emerald-300")}
            onClick={() => setPanel({ kind: "whatsapp", document })}
          >
            <MessageCircle aria-hidden />
            WhatsApp&apos;ta paylaş
          </Button>
        </>
      )}
    </>
  );

  return (
    <div className="flex flex-col gap-4">
      <Toaster toasts={toasts} onDismiss={dismissToast} />

      <ConfirmDialog
        open={dialog !== null}
        tone="default"
        title={dialog === "reactivate" ? "Teklifi aktif yap" : "Teklifi pasife al"}
        confirmLabel={dialog === "reactivate" ? "Aktif yap" : "Pasife al"}
        busyLabel="Kaydediliyor…"
        isBusy={toggling}
        onConfirm={() => void confirmToggle()}
        onCancel={() => setDialog(null)}
      >
        {dialog === "reactivate" ? (
          <p>
            Teklif tekrar Teklifler listesinde görünecek; düzenlenebilecek, gönderilebilecek ve
            sözleşmesi yapılabilecek.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            <p>
              <strong className="text-foreground">{offer.customerName}</strong> için hazırlanan teklif
              listeden kaldırılacak. Teklif silinmez; bilgileri ve belgeleri bu sayfada durur,
              gerekirse tekrar aktif yapılabilir.
            </p>
            {offer.status === "SENT" && <p>Bu teklif müşteriye gönderilmiş olarak kayıtlı.</p>}
            <label className="flex flex-col gap-1.5 text-foreground">
              <span className="text-xs font-medium">Gerekçe</span>
              <select
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value as DeactivationReason | "");
                  setReasonError(null);
                }}
                className="h-10 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Seçin…</option>
                {DEACTIVATION_REASONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </label>
            {reason === "Diğer" && (
              <label className="flex flex-col gap-1.5 text-foreground">
                <span className="text-xs font-medium">Açıklama</span>
                <input
                  value={note}
                  maxLength={300}
                  onChange={(event) => {
                    setNote(event.target.value);
                    setReasonError(null);
                  }}
                  className="h-10 rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </label>
            )}
            {reasonError && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                {reasonError}
              </p>
            )}
          </div>
        )}
      </ConfirmDialog>

      {panel?.kind === "edit" && (
        <OfferFormPanel
          offer={offer}
          onClose={() => setPanel(null)}
          onSaved={(next) => updated(next, "Teklif güncellendi.")}
        />
      )}
      {panel?.kind === "contract" && (
        <ContractPanel
          offer={offer}
          today={todayInIstanbul()}
          onClose={() => setPanel(null)}
          onSaved={(next) => updated(next, "Sözleşme oluşturuldu.")}
        />
      )}
      {panel?.kind === "email" && (
        <EmailPanel
          offer={offer}
          document={panel.document}
          onClose={() => setPanel(null)}
          onSent={(next, message) => updated(next, message)}
        />
      )}
      {panel?.kind === "whatsapp" && (
        <WhatsappPanel
          offer={offer}
          document={panel.document}
          onClose={() => setPanel(null)}
          onShared={(next) => updated(next, "WhatsApp paylaşımı kaydedildi.")}
        />
      )}

      <header className="flex flex-col gap-2 rounded-2xl border border-border bg-card px-5 pt-4 pb-3 sm:px-6">
        <Link
          href="/teklifler"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Teklifler
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-lg font-semibold tracking-tight sm:text-xl">{offer.customerName}</h1>
          <OfferStatusBadge status={offer.status} />
          {!offer.isActive && (
            <span className="inline-flex items-center rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:text-amber-300">
              Pasif
            </span>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          {offer.area.name} · {offer.type.name}
          {offer.usesNumber && (
            <>
              {" "}
              · {offer.number}
            </>
          )}
        </p>
        {/* İşlemler ayrı kart yerine başlığın içinde: sayfa ilk ekrana sığar */}
        <div
          role="group"
          aria-label="Teklif işlemleri"
          className="mt-1 flex flex-wrap gap-2 border-t border-border pt-3"
        >
          {documentActions("offer")}
          <span className="flex-1" />
          {offer.canEdit && (
            <Button variant="outline" className={actionClass} onClick={() => setPanel({ kind: "edit" })}>
              <Pencil aria-hidden />
              Düzenle
            </Button>
          )}
          {offer.canDeactivate && (
            <Button variant="outline" className={actionClass} onClick={openDeactivate}>
              <Archive aria-hidden />
              Pasife al
            </Button>
          )}
        </div>
      </header>

      {offer.deactivation && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-2xl border border-warning-border bg-warning-muted px-5 py-3 text-sm text-warning"
        >
          <Archive className="size-4 shrink-0" aria-hidden />
          <p className="min-w-0 flex-1">
            <span className="font-semibold">Bu teklif pasif.</span>{" "}
            {[offer.deactivation.by, formatDateTime(offer.deactivation.at)].filter(Boolean).join(" · ")}
            {offer.deactivation.reason && <> · Gerekçe: {offer.deactivation.reason}</>}
          </p>
          {offer.canReactivate && (
            <Button variant="outline" className="h-9 bg-background px-3" onClick={() => setDialog("reactivate")}>
              <ArchiveRestore aria-hidden />
              Aktif yap
            </Button>
          )}
        </div>
      )}

      {loadError && (
        <p className="flex items-start gap-2.5 rounded-xl border border-warning-border bg-warning-muted px-3 py-2 text-sm text-warning">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {loadError}
        </p>
      )}


      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <section aria-labelledby="offer-info" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
          <h2 id="offer-info" className="text-base font-semibold">
            Teklif bilgileri
          </h2>
          <dl className="grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt className="text-muted-foreground">Müşteri unvanı</dt>
            <dd>{offer.customerName}</dd>
            <dt className="text-muted-foreground">Adres</dt>
            <dd>{offer.customerAddress ? tidyAddress(offer.customerAddress) : <span className="text-muted-foreground">—</span>}</dd>            <dt className="text-muted-foreground">İlgili kişi</dt>
            <dd>{offer.contactName ?? <span className="text-muted-foreground">—</span>}</dd>
            <dt className="text-muted-foreground">Telefon</dt>
            <dd>{offer.contactPhone ?? <span className="text-muted-foreground">—</span>}</dd>
            <dt className="text-muted-foreground">E-posta</dt>
            <dd className="break-all">{offer.contactEmail ?? <span className="text-muted-foreground">—</span>}</dd>
            {offer.usesNumber && (
              <>
                <dt className="text-muted-foreground">Teklif no</dt>
                <dd>{offer.number}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Teklif tarihi</dt>
            <dd>{formatDay(offer.offerDate)}</dd>
            {offer.details?.tehlike_sinifi && (
              <>
                <dt className="text-muted-foreground">Tehlike sınıfı</dt>
                <dd>{offer.details.tehlike_sinifi}</dd>
              </>
            )}
            {offer.details?.calisan_sayisi && (
              <>
                <dt className="text-muted-foreground">Çalışan sayısı</dt>
                <dd>{offer.details.calisan_sayisi}</dd>
              </>
            )}
            {offer.details?.pricing === "per_person" ? (
              <>
                <dt className="text-muted-foreground">Fiyat</dt>
                <dd>
                  {offer.details.kisi_araligi} kişi için {formatPrice(offer.price)}, ilave kişi başı{" "}
                  {formatPrice(offer.details.ilave_kisi_fiyati ?? 0)}
                </dd>
                <dt className="text-muted-foreground">Toplam</dt>
                <dd>
                  <span className="font-semibold tabular-nums">{formatPrice(offer.totalPrice ?? offer.price)}</span>{" "}
                  <span className="font-medium">+ KDV</span>
                  <span className="text-muted-foreground"> · {priceUnitLabel(offer.priceUnit, offer.details?.odeme_donemi)}</span>
                </dd>
              </>
            ) : (
              <>
                <dt className="text-muted-foreground">Tutar</dt>
                <dd>
                  <span className="font-semibold tabular-nums">{formatPrice(offer.price)}</span>{" "}
                  <span className="font-medium">+ KDV</span>
                  <span className="text-muted-foreground">
                    {" "}
                    · {offer.details?.pricing === "fixed" ? "Sabit fiyat · " : ""}
                    {priceUnitLabel(offer.priceUnit, offer.details?.odeme_donemi)}
                  </span>
                </dd>
              </>
            )}
            <dt className="text-muted-foreground">Hazırlayan</dt>
            <dd>{offer.createdBy.name}</dd>
            <dt className="text-muted-foreground">İlgili ziyaret</dt>
            <dd>
              {offer.salesVisit ? (
                `${formatDay(offer.salesVisit.date)} · ${offer.salesVisit.firmName}`
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </dd>
            <dt className="text-muted-foreground">Şablon</dt>
            <dd>{offer.templateFileName}</dd>
          </dl>
          {!offer.canEdit && offer.isActive && (
            <p className="text-xs text-muted-foreground">
              Sözleşmesi yapılan teklif değiştirilemez; gerekirse sözleşmeyi yeniden oluşturabilirsiniz.
            </p>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <section aria-labelledby="offer-contract" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <h2 id="offer-contract" className="text-base font-semibold">
              Sözleşme
            </h2>
            {offer.contract ? (
              <>
                <dl className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-2 text-sm">
                  <dt className="text-muted-foreground">Tür</dt>
                  <dd className="font-medium">{offer.contract.label}</dd>
                  <dt className="text-muted-foreground">Bedel</dt>
                  <dd>
                    {offer.contract.details?.pricing === "per_person"
                      ? `${offer.contract.details.kisi_araligi} kişi için ${formatPrice(offer.contract.price)}, ilave kişi başı ${formatPrice(offer.contract.details.ilave_kisi_fiyati ?? 0)}`
                      : `${formatPrice(offer.contract.price)} + KDV · ${priceUnitLabel(offer.priceUnit, offer.details?.odeme_donemi)}`}
                  </dd>
                  <dt className="text-muted-foreground">Tarih</dt>
                  <dd>{formatDay(offer.contract.contractDate)}</dd>
                  <dt className="text-muted-foreground">Oluşturan</dt>
                  <dd>{offer.contract.createdBy}</dd>
                </dl>
                <div className="flex flex-wrap gap-2">{documentActions("contract")}</div>
                <Button
                  variant="ghost"
                  className="h-9 w-fit px-2 text-sm text-muted-foreground"
                  onClick={() => setPanel({ kind: "contract" })}
                >
                  Sözleşmeyi yeniden oluştur
                </Button>
              </>
            ) : !offer.isActive ? (
              <p className="text-sm text-muted-foreground">
                Pasif teklif için sözleşme oluşturulamaz. Önce teklifi aktif yapın.
              </p>
            ) : offer.contractOptions.length > 0 ? (
              <>
                <p className="text-sm leading-relaxed text-muted-foreground">
                  Firma teklifi kabul ederse sözleşme, teklifteki bilgilerle hazırlanır.
                </p>
                <Button
                  variant="outline"
                  className="h-9 w-fit border-primary px-3 font-semibold text-primary"
                  onClick={() => setPanel({ kind: "contract" })}
                >
                  <FilePlus2 aria-hidden />
                  Sözleşme oluştur
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Bu teklif türü için sözleşme şablonu yok.</p>
            )}
          </section>

          {offer.extras.length > 0 && (
            <section aria-labelledby="offer-extras" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
              <h2 id="offer-extras" className="text-base font-semibold">
                Ek belgeler
              </h2>
              <ul className="flex flex-col gap-2.5">
                {offer.extras.map((extra) => (
                  <li key={extra.templateId} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span className="font-medium">{extra.label}</span>
                    <span className="flex gap-2">
                      {(["docx", "pdf"] as const).map((format) => (
                        <Button
                          key={format}
                          variant="outline"
                          className="h-9 px-3"
                          disabled={busy !== null}
                          onClick={() => {
                            const key = `extra-${extra.templateId}-${format}`;
                            setBusy(key);
                            void downloadOfferExtra(offer.id, extra.templateId, format)
                              .catch((err) =>
                                showToast({ kind: "error", title: err instanceof Error ? err.message : "İndirilemedi." }),
                              )
                              .finally(() => setBusy(null));
                          }}
                        >
                          <Download aria-hidden />
                          {busy === `extra-${extra.templateId}-${format}` ? "…" : format === "docx" ? "Word" : "PDF"}
                        </Button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="offer-log" className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5">
            <h2 id="offer-log" className="text-base font-semibold">
              Geçmiş
            </h2>
            <ol className="flex flex-col gap-3.5 text-sm">
              {offer.events.map((event) => (
                <li key={event.id} className="flex gap-3">
                  <span
                    aria-hidden
                    className={cn("mt-1.5 size-2.5 shrink-0 rounded-full", EVENT_DOTS[event.type] ?? "bg-slate-400")}
                  />
                  <div className="min-w-0">
                    <div className="font-medium">
                      {OFFER_EVENT_LABELS[event.type]}
                      {event.document === "contract" && !event.type.startsWith("CONTRACT") && " (sözleşme)"}
                    </div>
                    <div className="text-xs break-words text-muted-foreground">
                      {[event.detail, event.actor, formatDateTime(event.createdAt)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}
