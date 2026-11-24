"use client";

import { useState } from "react";
import { FileText, Mail, MessageCircle, Paperclip } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  fetchOfferFile,
  logOfferEmail,
  logWhatsappShare,
  saveFile,
  whatsappNumber,
  type OfferDetail,
  type OfferDocument,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { ErrorNote, Field, fieldClass } from "./offer-ui";

const documentTitle = (offer: OfferDetail, document: OfferDocument) =>
  document === "contract" ? "Hizmet Sözleşmesi" : `${offer.type.name} Teklifi`;

/**
 * Müşteriye giden hazır metinler (kurumsal dil). Satışçı göndermeden önce
 * panelde değiştirebilir. Teklif numarası metinde yazmaz; PDF'te ve e-posta
 * konusunda referans olarak bulunur.
 */
function messageBody(document: OfferDocument): string {
  return document === "contract"
    ? "Görüşmemiz doğrultusunda hazırlanan hizmet sözleşmesi ekte bilgilerinize sunulmuştur. " +
        "İmzalı nüshasının tarafımıza iletilmesini rica ederiz."
    : "Görüşmemiz doğrultusunda hazırlanan teklifimiz ekte bilgilerinize sunulmuştur. " +
        "Onayınız ile birlikte işlemlere en kısa sürede başlanacaktır.";
}

function emailMessage(document: OfferDocument, sender: string): string {
  const closing =
    document === "contract"
      ? "İyi çalışmalar dileriz."
      : "Konu ile ilgili geri dönüşlerinizi bekler, iyi çalışmalar dileriz.";
  return `Sayın Yetkili,\n\n${messageBody(document)}\n\n${closing}\n\nSaygılarımızla,\n${sender}`;
}

function whatsappMessage(document: OfferDocument, sender: string): string {
  const closing =
    document === "contract"
      ? "İyi çalışmalar dileriz."
      : "Konu ile ilgili geri dönüşlerinizi bekler, iyi çalışmalar dileriz.";
  return `Sayın Yetkili, ${messageBody(document).charAt(0).toLocaleLowerCase("tr-TR")}${messageBody(document).slice(1)} ${closing}\n\nSaygılarımızla,\n${sender}`;
}

const TURKISH_ASCII: Record<string, string> = {
  ç: "c", Ç: "C", ğ: "g", Ğ: "G", ı: "i", İ: "I", ö: "o", Ö: "O", ş: "s", Ş: "S", ü: "u", Ü: "U",
};

/** Dosya adı sunucudaki gibi Türkçe karaktersiz gösterilir */
const asciiFileName = (name: string) =>
  name.replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => TURKISH_ASCII[ch] ?? ch);

/** "a@b.com, c@d.com" → ["a@b.com", "c@d.com"] */
const splitEmails = (value: string) =>
  value
    .split(/[,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);

/** Metni UTF-8 base64'e çevirir (e-posta dosyası için) */
function base64Utf8(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** Uzun base64'ü e-posta standardındaki gibi 76 karakterlik satırlara böler */
const wrap76 = (value: string) => value.replace(/.{1,76}/g, "$&\r\n").trimEnd();

/** Türkçe karakterli başlık (konu, dosya adı) */
const encodedWord = (value: string) => `=?UTF-8?B?${base64Utf8(value)}?=`;

/**
 * PDF ekli, henüz gönderilmemiş bir e-posta taslağı (.eml) oluşturur.
 * "X-Unsent: 1" sayesinde Outlook programı dosyayı açınca okunacak bir e-posta
 * değil, gönderilmeye hazır bir taslak olarak açar; e-posta o an Outlook'ta
 * açık olan hesaptan gider.
 */
async function buildDraftEml(input: {
  to: string[];
  cc: string[];
  subject: string;
  message: string;
  file: File;
}): Promise<File> {
  const boundary = `kokpit-${Date.now().toString(36)}`;
  const pdf = bytesToBase64(new Uint8Array(await input.file.arrayBuffer()));
  const lines = [
    "X-Unsent: 1",
    ...(input.to.length > 0 ? [`To: ${input.to.join(", ")}`] : []),
    ...(input.cc.length > 0 ? [`Cc: ${input.cc.join(", ")}`] : []),
    `Subject: ${encodedWord(input.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(base64Utf8(input.message.replace(/\r?\n/g, "\r\n"))),
    "",
    `--${boundary}`,
    `Content-Type: application/pdf; name="${encodedWord(input.file.name)}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename="${encodedWord(input.file.name)}"`,
    "",
    wrap76(pdf),
    "",
    `--${boundary}--`,
    "",
  ];
  const name = input.file.name.replace(/\.pdf$/i, "") + " (taslak).eml";
  return new File([lines.join("\r\n")], name, { type: "message/rfc822" });
}

/**
 * Teklifi ya da sözleşmeyi e-postayla gönderme. E-posta Kokpit'ten değil,
 * satışçının kendi e-posta programından, o an açık olan hesabından gider:
 * - "E-posta programında aç": PDF iner, e-posta programı alıcı, konu ve mesaj
 *   hazır açılır; satışçı PDF'i ekleyip gönderir. (Tarayıcılar hazır e-postaya
 *   dosya eklemeye izin vermez.)
 * - "Outlook'ta ekli taslak": bilgisayarında Outlook programı olanlar için,
 *   PDF'i ekli bir taslak dosyası iner; açınca Outlook'ta gönderilmeye hazır gelir.
 * Kokpit gönderimi kaydeder; teklif "Gönderildi" olur.
 */
export function EmailPanel({
  offer,
  document,
  onClose,
  onSent,
}: {
  offer: OfferDetail;
  document: OfferDocument;
  onClose: () => void;
  onSent: (offer: OfferDetail, message: string) => void;
}) {
  const user = useSessionUser();
  const customer = document === "contract" ? offer.contract!.customerName : offer.customerName;

  const [to, setTo] = useState(offer.salesVisit?.email ?? "");
  const [cc, setCc] = useState("");
  const [subject, setSubject] = useState(
    document === "contract"
      ? `Hizmet Sözleşmesi – ${customer}`
      : offer.usesNumber
        ? `${documentTitle(offer, document)} – ${offer.number}`
        : `${documentTitle(offer, document)} – ${customer}`,
  );
  const [message, setMessage] = useState(() =>
    emailMessage(document, `${user.firstName} ${user.lastName}`.trim()),
  );
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"mailto" | "eml" | null>(null);

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const toList = splitEmails(to);
  const ccList = splitEmails(cc);
  const toError = toList.some((item) => !emailPattern.test(item)) ? "Geçersiz e-posta adresi var." : null;
  const ccError = ccList.some((item) => !emailPattern.test(item)) ? "Geçersiz e-posta adresi var." : null;

  async function open(mode: "mailto" | "eml") {
    setError(null);
    if (toError || ccError || !subject.trim()) return;

    setWorking(mode);
    try {
      const file = await fetchOfferFile(offer.id, document, "pdf");

      if (mode === "eml") {
        saveFile(await buildDraftEml({ to: toList, cc: ccList, subject: subject.trim(), message, file }));
      } else {
        saveFile(file);
        const params = new URLSearchParams();
        if (ccList.length > 0) params.set("cc", ccList.join(","));
        params.set("subject", subject.trim());
        params.set("body", message);
        // URLSearchParams boşluğu "+" yapar; e-posta programları "%20" bekler
        const query = params.toString().replace(/\+/g, "%20");
        window.location.href = `mailto:${toList.map(encodeURIComponent).join(",")}?${query}`;
      }

      onSent(
        await logOfferEmail(offer.id, { document, to: toList, cc: ccList }),
        mode === "eml"
          ? "Taslak indi. Açıp Outlook'ta Gönder'e basın."
          : "PDF indi. Açılan e-postaya ekleyip gönderin.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "E-posta hazırlanamadı.");
    } finally {
      setWorking(null);
    }
  }

  return (
    <SidePanel label="E-postayla gönder" onClose={onClose}>
      <div className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">
            {document === "contract" ? "Sözleşmeyi" : "Teklifi"} e-postayla gönder
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Kendi e-posta hesabınızdan gönderilir.</p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}

          <Field
            id="mail-to"
            label="Alıcı"
            error={toError}
            hint="Birden fazla adres virgülle ayrılabilir."
          >
            <input
              id="mail-to"
              type="email"
              multiple
              value={to}
              onChange={(event) => setTo(event.target.value)}
              aria-invalid={Boolean(toError)}
              placeholder="ornek@firma.com"
              className={cn(fieldClass, "h-10", toError ? "border-destructive" : "border-input")}
            />
          </Field>

          <Field id="mail-cc" label="Bilgi (CC)" error={ccError}>
            <input
              id="mail-cc"
              type="email"
              multiple
              value={cc}
              onChange={(event) => setCc(event.target.value)}
              className={cn(fieldClass, "h-10", ccError ? "border-destructive" : "border-input")}
            />
          </Field>

          <Field
            id="mail-subject"
            label="Konu"
            required
            error={!subject.trim() ? "Konu zorunludur." : null}
          >
            <input
              id="mail-subject"
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
              className={cn(fieldClass, "h-10 border-input")}
            />
          </Field>

          <Field id="mail-message" label="Mesaj">
            <textarea
              id="mail-message"
              rows={8}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </Field>

          <div className="flex items-center gap-2.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-sm">
            <FileText className="size-4 shrink-0 text-red-600" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-medium">
              {asciiFileName(
                `${customer.replace(/\.+$/, "")} - ${document === "contract" ? "Sozlesme" : `${offer.type.name} Teklifi`}.pdf`,
              )}
            </span>
          </div>
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            variant="outline"
            className="h-10 px-4"
            disabled={working !== null || Boolean(toError || ccError) || !subject.trim()}
            onClick={() => void open("mailto")}
            title="Gmail ya da başka bir e-posta programı: PDF iner, e-postaya siz eklersiniz"
          >
            <Mail aria-hidden />
            {working === "mailto" ? "Hazırlanıyor…" : "Diğer e-posta"}
          </Button>
          <Button
            type="button"
            className="h-10 px-5 font-semibold"
            disabled={working !== null || Boolean(toError || ccError) || !subject.trim()}
            onClick={() => void open("eml")}
          >
            <Paperclip aria-hidden />
            {working === "eml" ? "Hazırlanıyor…" : "Outlook'ta aç (PDF ekli)"}
          </Button>
        </div>
      </div>
    </SidePanel>
  );
}

/**
 * Telefon ya da tablet mi? Bilgisayardaki Chrome da dosya paylaşmayı desteklediği
 * için (Windows paylaşım penceresi) sadece "paylaşabiliyor mu"ya bakmak yetmez.
 */
function isMobileDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  const uaData = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData;
  if (uaData && typeof uaData.mobile === "boolean") return uaData.mobile;
  const ua = navigator.userAgent;
  // iPad masaüstü sürümü gibi görünür; dokunmatik ekranından ayırt edilir
  return /Android|iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

/** Telefonda PDF doğrudan paylaşım menüsüyle WhatsApp'a gönderilebilir mi */
function canShareFiles(): boolean {
  try {
    return (
      isMobileDevice() &&
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [new File([""], "a.pdf", { type: "application/pdf" })] })
    );
  } catch {
    return false;
  }
}

/**
 * WhatsApp ile paylaşım. Telefonda PDF doğrudan paylaşım menüsüyle WhatsApp'a
 * gider. Bilgisayarda PDF indirilir ve WhatsApp, numara ve hazır mesajla
 * açılır; kişi PDF'i sohbete sürükler. (WhatsApp'ın normal bağlantısı mesaja
 * dosya eklemeye izin vermiyor.)
 */
export function WhatsappPanel({
  offer,
  document,
  onClose,
  onShared,
}: {
  offer: OfferDetail;
  document: OfferDocument;
  onClose: () => void;
  onShared: (offer: OfferDetail) => void;
}) {
  const user = useSessionUser();
  const shareFiles = canShareFiles();

  const [phone, setPhone] = useState(offer.salesVisit?.phone ?? "");
  const [message, setMessage] = useState(() =>
    whatsappMessage(document, `${user.firstName} ${user.lastName}`.trim()),
  );
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const number = phone.trim() ? whatsappNumber(phone) : null;
  const phoneError = phone.trim() && !number ? "Telefon numarası geçersiz görünüyor." : null;

  async function share() {
    setError(null);
    if (phoneError) return;

    // Açılır pencere engellenmesin diye pencere hemen açılır, adres sonra verilir
    const win = shareFiles ? null : window.open("about:blank", "_blank");
    setIsWorking(true);
    try {
      const file = await fetchOfferFile(offer.id, document, "pdf");

      if (shareFiles) {
        try {
          await navigator.share({ files: [file], text: message });
        } catch (err) {
          // Kişi paylaşım menüsünü kapattıysa kayıt tutulmaz
          if ((err as Error).name === "AbortError") return;
          throw err;
        }
      } else {
        saveFile(file);
        const url = `https://wa.me/${number ?? ""}?text=${encodeURIComponent(message)}`;
        if (win) win.location.href = url;
        else window.open(url, "_blank");
      }

      onShared(await logWhatsappShare(offer.id, document, phone.trim() || null));
    } catch (err) {
      win?.close();
      setError(err instanceof Error ? err.message : "Paylaşım hazırlanamadı.");
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <SidePanel label="WhatsApp'ta paylaş" onClose={onClose}>
      <div className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">WhatsApp&apos;ta paylaş</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {shareFiles
              ? "PDF, telefonunuzun paylaşım menüsüyle WhatsApp'a gönderilir."
              : "PDF bilgisayarınıza iner ve WhatsApp açılır. İnen PDF'i sohbete sürükleyip gönderin."}
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}

          {!shareFiles && (
            <Field
              id="wa-phone"
              label="Telefon"
              error={phoneError}
              hint="Boş bırakırsanız WhatsApp'ta kişiyi kendiniz seçersiniz."
            >
              <input
                id="wa-phone"
                type="tel"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="0532 000 00 00"
                className={cn(fieldClass, "h-10", phoneError ? "border-destructive" : "border-input")}
              />
            </Field>
          )}

          <Field id="wa-message" label="Mesaj">
            <textarea
              id="wa-message"
              rows={5}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              className={cn(fieldClass, "resize-y border-input py-2.5 leading-relaxed")}
            />
          </Field>
        </div>

        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            className="h-10 bg-emerald-700 px-5 font-semibold text-white hover:bg-emerald-800"
            disabled={isWorking || Boolean(phoneError)}
            onClick={() => void share()}
          >
            <MessageCircle aria-hidden />
            {isWorking ? "Hazırlanıyor…" : shareFiles ? "Paylaş" : "PDF'i indir ve WhatsApp'ı aç"}
          </Button>
        </div>
      </div>
    </SidePanel>
  );
}
