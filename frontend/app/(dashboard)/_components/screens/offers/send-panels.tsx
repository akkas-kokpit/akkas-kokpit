"use client";

import { useEffect, useState } from "react";
import { FileText, Mail, MessageCircle, Paperclip } from "lucide-react";

import { useSessionUser } from "@/components/auth/route-guard";
import { SidePanel } from "@/components/side-panel";
import { Button } from "@/components/ui/button";
import {
  buildSignatureForJpeg,
  renderSignatureJpeg,
  SIGNATURE_LEGAL_TEXT,
  signatureAssetBaseUrl,
} from "@/lib/email-signature";
import { fetchMySignatureData } from "@/lib/my-signature";
import {
  fetchOfferFile,
  logOfferEmail,
  logWhatsappShare,
  saveFile,
  typeNameWithPeriod,
  whatsappNumber,
  type OfferDetail,
  type OfferDocument,
} from "@/lib/offers";
import { cn } from "@/lib/utils";

import { ErrorNote, Field, fieldClass } from "./offer-ui";

/** Seçilen ödeme dönemiyle tür adı (Yıllık seçildiyse "ProKVK Yıllık Üyelik") */
const offerTypeName = (offer: OfferDetail) => typeNameWithPeriod(offer.type.name, offer.details?.odeme_donemi);

const documentTitle = (offer: OfferDetail, document: OfferDocument) =>
  document === "contract" ? "Hizmet Sözleşmesi" : `${offerTypeName(offer)} Teklifi`;

/**
 * Müşteriye giden hazır metinler (kurumsal dil). Alana göre (OSGB, KVKK)
 * satış ekibinin kullandığı metinler; satışçı göndermeden önce panelde
 * değiştirebilir. Teklif numarası metinde yazmaz; PDF'te bulunur.
 */
function offerParagraphs(offer: OfferDetail): string[] {
  const area = `${offer.area.code} ${offer.area.name}`.toUpperCase();
  const approval = "İlgili teklifimizi onaylamanız durumunda tarafınıza sözleşmemiz gönderilecektir.";
  const contact = "Aklınıza takılan bir husus olması durumunda tarafımız ile iletişime geçebilirsiniz.";

  if (area.includes("OSG")) {
    return [
      "Sizler ile görüşmemize istinaden firmanıza özel hazırlamış olduğumuz İş Sağlığı ve Güvenliği (OSGB) hizmeti teklifimiz ektedir.",
      approval,
      contact,
      "Değerlendirmenizin olumlu sonuçlanmasını temenni ederiz.",
    ];
  }
  if (area.includes("KVK")) {
    return [
      `Sizler ile görüşmemize istinaden Kişisel Verilerin Korunması Kanunu uyumluluk süreçleri kapsamında firmanıza özel hazırlamış olduğumuz ${offerTypeName(offer)} teklifimiz ektedir.`,
      approval,
      contact,
      "Veri yolculuğunuzda birlikte yol alabilmek dileğiyle.",
    ];
  }
  // Diğer alanlar: aynı yapı, teklif türünün adıyla
  return [
    `Sizler ile görüşmemize istinaden firmanıza özel hazırlamış olduğumuz ${offerTypeName(offer)} teklifimiz ektedir.`,
    approval,
    contact,
    "Değerlendirmenizin olumlu sonuçlanmasını temenni ederiz.",
  ];
}

function contractParagraphs(): string[] {
  return [
    "Görüşmemiz doğrultusunda hazırlanan hizmet sözleşmesi ekte bilgilerinize sunulmuştur.",
    "İmzalı nüshasının tarafımıza iletilmesini rica ederiz.",
    "Aklınıza takılan bir husus olması durumunda tarafımız ile iletişime geçebilirsiniz.",
  ];
}

/** sender boşsa (kurumsal imza ekleniyorsa) ad soyad yazılmaz */
function emailMessage(offer: OfferDetail, document: OfferDocument, sender: string | null): string {
  const paragraphs = document === "contract" ? contractParagraphs() : offerParagraphs(offer);
  return ["Sayın Yetkili,", ...paragraphs, `İyi çalışmalar dileriz.${sender ? `\n${sender}` : ""}`].join("\n\n");
}

/** WhatsApp metni e-postayla aynı; imza resmi eklenemediği için ad soyad yazar */
function whatsappMessage(offer: OfferDetail, document: OfferDocument, sender: string): string {
  return emailMessage(offer, document, sender);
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

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** E-postanın içine gömülen imza resminin kimliği (HTML'de cid: ile çağrılır) */
const SIGNATURE_CID = "kokpit-imza";

/**
 * Mesajın HTML hali: paragraflar korunur, Outlook'ta kurumsal yazı tipiyle görünür.
 * İmza varsa altına imza resmi ve KVKK metni eklenir (Mail imzam'daki standart).
 */
function messageHtml(message: string, withSignature: boolean): string {
  const paragraphs = message
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((part) => `<p style="margin:0 0 12px 0;">${escapeHtml(part).replace(/\n/g, "<br>")}</p>`)
    .join("");
  // Outlook genişlik sınırını (max-width) dikkate almaz; imza ve KVKK metni
  // 700 piksellik bir tabloya konur, metin imzayla aynı genişlikte kalır.
  const signature = withSignature
    ? `<table role="presentation" width="700" cellpadding="0" cellspacing="0" border="0" style="width:700px;border-collapse:collapse;margin-top:16px;">` +
      `<tr><td style="padding:0;"><img src="cid:${SIGNATURE_CID}" width="700" alt="E-posta imzası" style="display:block;border:0;width:700px;height:auto;"></td></tr>` +
      `<tr><td style="padding:8px 0 0 0;font-family:Calibri,Arial,Helvetica,sans-serif;font-size:8pt;line-height:11pt;color:#8a8a8a;text-align:justify;">${escapeHtml(SIGNATURE_LEGAL_TEXT)}</td></tr>` +
      `</table>`
    : "";
  return (
    `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body>` +
    `<div style="font-family:Calibri,Arial,Helvetica,sans-serif;font-size:11pt;color:#222222;">${paragraphs}${signature}</div>` +
    `</body></html>`
  );
}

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
  /** Kurumsal imza resmi (JPEG, base64); yoksa e-posta imzasız hazırlanır */
  signatureJpeg: string | null;
}): Promise<File> {
  const stamp = Date.now().toString(36);
  const boundary = `kokpit-${stamp}`;
  const related = `kokpit-rel-${stamp}`;
  const alternative = `kokpit-alt-${stamp}`;
  const pdf = bytesToBase64(new Uint8Array(await input.file.arrayBuffer()));
  const withSignature = Boolean(input.signatureJpeg);
  const plain = withSignature ? `${input.message}\n\n${SIGNATURE_LEGAL_TEXT}` : input.message;

  // Metin: düz yazı ve HTML birlikte (Outlook HTML'i gösterir)
  const bodyParts = [
    `Content-Type: multipart/alternative; boundary="${alternative}"`,
    "",
    `--${alternative}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(base64Utf8(plain.replace(/\r?\n/g, "\r\n"))),
    "",
    `--${alternative}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(base64Utf8(messageHtml(input.message, withSignature))),
    "",
    `--${alternative}--`,
  ];

  // İmza resmi e-postanın içine gömülür: internetten yüklenmez, müşteride her zaman görünür
  const body = withSignature
    ? [
        `Content-Type: multipart/related; boundary="${related}"`,
        "",
        `--${related}`,
        ...bodyParts,
        "",
        `--${related}`,
        'Content-Type: image/jpeg; name="imza.jpg"',
        "Content-Transfer-Encoding: base64",
        `Content-ID: <${SIGNATURE_CID}>`,
        'Content-Disposition: inline; filename="imza.jpg"',
        "",
        wrap76(input.signatureJpeg!),
        "",
        `--${related}--`,
      ]
    : bodyParts;

  const lines = [
    "X-Unsent: 1",
    ...(input.to.length > 0 ? [`To: ${input.to.join(", ")}`] : []),
    ...(input.cc.length > 0 ? [`Cc: ${input.cc.join(", ")}`] : []),
    `Subject: ${encodedWord(input.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    ...body,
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

type SignatureState =
  /** Telefonda paylaşım menüsü düz metin taşır; imza resmi eklenemez */
  | { status: "unavailable" }
  | { status: "loading" }
  | { status: "ready"; jpegBase64: string }
  | { status: "missing"; missing: string[] }
  | { status: "error" };

/**
 * Giriş yapan kişinin kurumsal imzası: Mail imzam sayfasındakiyle aynı JPEG.
 * Unvan ya da şirket cebi eksikse imza oluşturulmaz (Mail imzam'daki kural).
 */
async function loadSignature(): Promise<SignatureState> {
  try {
    const { user, profile } = await fetchMySignatureData();
    const titleTr = profile.jobTitle?.nameTr ?? null;
    const missing = [...(titleTr ? [] : ["Unvan"]), ...(user.phone ? [] : ["Şirket cep"])];
    if (missing.length > 0) return { status: "missing", missing };

    const dataUrl = await renderSignatureJpeg(
      buildSignatureForJpeg(
        {
          fullName: `${user.firstName} ${user.lastName}`.trim(),
          lastName: user.lastName,
          titleTr,
          titleEn: profile.jobTitle?.nameEn ?? null,
          mobile: user.phone,
          email: user.email,
        },
        signatureAssetBaseUrl(),
      ),
    );
    const jpegBase64 = dataUrl.split(",")[1];
    return jpegBase64 ? { status: "ready", jpegBase64 } : { status: "error" };
  } catch {
    return { status: "error" };
  }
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

  const [to, setTo] = useState(offer.contactEmail ?? offer.salesVisit?.email ?? "");
  const [cc, setCc] = useState("");
  // Konu: önce firma adı, sonra belge türü (PDF'in dosya adıyla aynı sıra).
  // Teklif numarası müşteriye giden metinlerde yazmaz; PDF'te var.
  const [subject, setSubject] = useState(`${customer} – ${documentTitle(offer, document)}`);
  const senderName = `${user.firstName} ${user.lastName}`.trim();
  const messageWithName = emailMessage(offer, document, senderName);
  const messageForSignature = emailMessage(offer, document, null);
  const [message, setMessage] = useState(messageWithName);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<"mailto" | "eml" | "share" | null>(null);
  /** Telefon / tablet: e-posta paylaşım menüsüyle, PDF ekli gider */
  const shareFiles = canShareFiles();
  const [signature, setSignature] = useState<SignatureState>(() =>
    canShareFiles() ? { status: "unavailable" } : { status: "loading" },
  );

  // Kişinin Mail imzam'daki kurumsal imzası (JPEG) hazırlanır (bilgisayarda)
  useEffect(() => {
    if (canShareFiles()) return;
    let cancelled = false;
    void loadSignature().then((next) => {
      if (!cancelled) setSignature(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // İmza eklenecekse ad soyad metinde tekrar yazılmaz (metin değiştirilmediyse)
  useEffect(() => {
    if (signature.status !== "ready") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessage((current) => (current === messageWithName ? messageForSignature : current));
  }, [signature.status, messageWithName, messageForSignature]);

  // İmza eklenemiyorsa ad soyad metinde kalır
  const emlMessage =
    signature.status === "ready" || message !== messageForSignature ? message : messageWithName;

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const toList = splitEmails(to);
  const ccList = splitEmails(cc);
  const toError = toList.some((item) => !emailPattern.test(item)) ? "Geçersiz e-posta adresi var." : null;
  const ccError = ccList.some((item) => !emailPattern.test(item)) ? "Geçersiz e-posta adresi var." : null;

  async function open(mode: "mailto" | "eml" | "share") {
    setError(null);
    if (toError || ccError || !subject.trim()) return;

    setWorking(mode);
    try {
      const file = await fetchOfferFile(offer.id, document, "pdf");

      if (mode === "share") {
        try {
          await navigator.share({ files: [file], title: subject.trim(), text: message });
        } catch (err) {
          // Kişi paylaşım menüsünü kapattıysa kayıt tutulmaz
          if ((err as Error).name === "AbortError") return;
          throw err;
        }
      } else if (mode === "eml") {
        saveFile(
          await buildDraftEml({
            to: toList,
            cc: ccList,
            subject: subject.trim(),
            message: emlMessage,
            file,
            signatureJpeg: signature.status === "ready" ? signature.jpegBase64 : null,
          }),
        );
      } else {
        saveFile(file);
        const params = new URLSearchParams();
        if (ccList.length > 0) params.set("cc", ccList.join(","));
        params.set("subject", subject.trim());
        // Bu yöntemde imza eklenemez; ad soyad metinde kalır
        params.set("body", message === messageForSignature ? messageWithName : message);
        // URLSearchParams boşluğu "+" yapar; e-posta programları "%20" bekler
        const query = params.toString().replace(/\+/g, "%20");
        // Kayıt, e-posta uygulaması açılmadan yazılır: telefonda uygulamaya
        // geçilirken sayfanın bağlantısı kesilir ve sonradan gönderilen istek yarım kalır.
        const logged = await logOfferEmail(offer.id, { document, to: toList, cc: ccList });
        window.location.href = `mailto:${toList.map(encodeURIComponent).join(",")}?${query}`;
        onSent(logged, "PDF indi. Açılan e-postaya ekleyip gönderin.");
        return;
      }

      onSent(
        await logOfferEmail(offer.id, { document, to: toList, cc: ccList }),
        mode === "share"
          ? "Teklif e-posta uygulamanıza aktarıldı."
          : "E-posta taslağı indirildi. Açtığınızda Outlook'ta PDF ekli olarak açılır; Gönder'e basmanız yeterli.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "E-posta hazırlanamadı.");
    } finally {
      setWorking(null);
    }
  }

  return (
    <SidePanel zoom={0.75} label="E-postayla gönder" onClose={onClose}>
      <div className="flex min-h-full flex-col">
        <div className="border-b border-border px-6 pt-6 pb-4 pr-14">
          <h2 className="text-lg font-semibold">
            {document === "contract" ? "Sözleşmeyi" : "Teklifi"} e-postayla gönder
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {shareFiles
              ? "PDF, telefonunuzun paylaşım menüsüyle e-posta uygulamanıza ekli olarak aktarılır."
              : "Kendi e-posta hesabınızdan gönderilir."}
          </p>
        </div>

        <div className="flex flex-1 flex-col gap-5 px-6 py-5">
          {error && <ErrorNote>{error}</ErrorNote>}

          {shareFiles ? (
            <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-sm text-muted-foreground">
              Alıcıyı açılan e-posta uygulamasında seçersiniz.
              {offer.salesVisit?.email && (
                <>
                  {" "}
                  Ziyaret kaydındaki e-posta:{" "}
                  <span className="font-medium text-foreground">{offer.salesVisit.email}</span>
                </>
              )}
            </p>
          ) : (
            <>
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
            </>
          )}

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

          <p className="-mt-2 text-xs text-muted-foreground">
            {signature.status === "unavailable" &&
              "Telefonda kurumsal imza resmi eklenemez; e-posta uygulamanızın kendi imzası kullanılır."}
            {signature.status === "loading" && "Kurumsal imzanız hazırlanıyor…"}
            {signature.status === "ready" &&
              "Kurumsal mail imzanız ve KVKK metni, “Outlook'ta aç” ile e-postanın sonuna eklenir."}
            {signature.status === "missing" &&
              `Kurumsal imzanız eklenemedi: kişi kartınızda ${signature.missing.join(" ve ")} eksik. E-postanın sonunda adınız yazar.`}
            {signature.status === "error" &&
              "Kurumsal imzanız hazırlanamadı. E-postanın sonunda adınız yazar."}
          </p>

          <div className="flex items-center gap-2.5 rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-sm">
            <FileText className="size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
            <span className="min-w-0 flex-1 truncate font-medium">
              {asciiFileName(
                `${customer.replace(/\.+$/, "")} - ${document === "contract" ? "Sozlesme" : `${offerTypeName(offer)} Teklifi`}.pdf`,
              )}
            </span>
          </div>

          {!shareFiles && (
          <details className="rounded-lg border border-border px-3 py-2.5 text-xs text-muted-foreground">
            <summary className="cursor-pointer font-medium text-foreground">
              Outlook kendiliğinden açılmıyor mu?
            </summary>
            <ol className="mt-2 flex list-decimal flex-col gap-1 pl-5">
              <li>Tarayıcının sağ üstündeki indirilenler simgesine tıklayın.</li>
              <li>İnen “(taslak).eml” dosyasının yanındaki ⋮ menüsünü açın.</li>
              <li>“Bu tür dosyaları her zaman aç” seçeneğini işaretleyin.</li>
            </ol>
            <p className="mt-2">
              Bu ayar her bilgisayarda bir kez yapılır. Sonraki gönderimlerde Outlook, PDF ekli e-postayla
              kendiliğinden açılır.
            </p>
          </details>
          )}
        </div>

        <div className="sticky bottom-0 flex flex-wrap justify-end gap-2.5 border-t border-border bg-card px-6 py-4">
          <Button type="button" variant="outline" className="h-10 px-4" onClick={onClose}>
            Vazgeç
          </Button>
          {shareFiles ? (
            <Button
              type="button"
              className="h-10 px-5 font-semibold"
              disabled={working !== null || !subject.trim()}
              onClick={() => void open("share")}
            >
              <Mail aria-hidden />
              {working === "share" ? "Hazırlanıyor…" : "E-posta uygulamasında aç"}
            </Button>
          ) : (
            <>
          <Button
            type="button"
            variant="outline"
            className="h-10 px-4"
            disabled={working !== null || Boolean(toError || ccError) || !subject.trim()}
            onClick={() => void open("mailto")}
            title="Gmail ya da başka bir e-posta programı: PDF iner, e-postaya siz eklersiniz. Bu yöntemde kurumsal imza eklenemez."
          >
            <Mail aria-hidden />
            {working === "mailto" ? "Hazırlanıyor…" : "Diğer e-posta"}
          </Button>
          <Button
            type="button"
            className="h-10 px-5 font-semibold"
            disabled={
              working !== null || signature.status === "loading" || Boolean(toError || ccError) || !subject.trim()
            }
            onClick={() => void open("eml")}
          >
            <Paperclip aria-hidden />
            {working === "eml"
              ? "Hazırlanıyor…"
              : signature.status === "loading"
                ? "İmza hazırlanıyor…"
                : "Outlook'ta aç (PDF ekli)"}
          </Button>
            </>
          )}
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

  const [phone, setPhone] = useState(offer.contactPhone ?? offer.salesVisit?.phone ?? "");
  const [message, setMessage] = useState(() =>
    whatsappMessage(offer, document, `${user.firstName} ${user.lastName}`.trim()),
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
    <SidePanel zoom={0.75} label="WhatsApp'ta paylaş" onClose={onClose}>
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
                placeholder="0 532 000 00 00"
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
