"use client";

/**
 * Kişi kartında, İletişim bölümünün altında duran "E-posta imzası" kutusu.
 *
 * Kişi kartındaki bilgilerden (Ad Soyad, Unvan, Title (EN), şirket cebi,
 * Outlook e-postası) şirket standardındaki imzayı üretir. Kart güncellenince
 * imza da kendiliğinden güncellenir. Görünüm, person-card-ui'daki Section
 * kutusuyla aynıdır; o dosyaya dokunmamak için başlık burada çizilir.
 */

import { useMemo, useRef, useState } from "react";
import { CircleAlert, Copy, Download, FileImage, FileText, Pencil, Signature, X } from "lucide-react";

import { SignatureInfoForm } from "@/components/email-signature/signature-info-form";

import {
    buildEmailSignature,
    buildSignatureForJpeg,
    copyPlainText,
    copySignatureHtml,
    downloadSignatureHtml,
    downloadSignatureJpeg,
    SIGNATURE_LEGAL_TEXT,
    signatureAssetBaseUrl,
    signatureDocument,
} from "@/lib/email-signature";
import type { PersonnelProfile } from "@/lib/personnel";
import { signaturePhoneOf, toSignatureRow } from "@/lib/signatures";
import { fullName, type Person } from "@/lib/users";

import type { Notify } from "./person-sections";

/** person-card-ui'daki "Düzenle" / "Ekle" butonlarıyla aynı görünüm */
const headerButtonClass =
    "inline-flex h-7 items-center gap-1 rounded-md border border-accent bg-accent/50 px-2.5 text-xs font-medium text-primary transition-colors hover:border-primary hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

export function EmailSignatureSection({
    person,
    profile,
    onNotify,
    canEditSignature = false,
    onUpdated,
}: {
    person: Person;
    profile: PersonnelProfile;
    onNotify: Notify;
    /** "Mail imzası bilgilerini düzenle": unvan ve şirket cebi buradan da güncellenir */
    canEditSignature?: boolean;
    /** Kaydedince kişi ve kart yeniden yüklenir */
    onUpdated?: () => void;
}) {
    const [editing, setEditing] = useState(false);
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [height, setHeight] = useState(560);
    const [busy, setBusy] = useState<null | "copy" | "jpeg" | "legal">(null);

    const name = fullName(person);
    const titleTr = profile.jobTitle?.nameTr ?? null;
    const titleEn = profile.jobTitle?.nameEn ?? null;
    // İmzadaki cep: şirket cebi, yoksa şahsi telefon
    const { phone: mobile, source: mobileSource } = signaturePhoneOf(profile, person.phone);

    const signaturePerson = useMemo(
        () => ({
            fullName: name,
            // Soyadı alanının tamamı imzada büyük yazılır ("Bulan Tuncer" -> "BULAN TUNCER")
            lastName: person.lastName,
            titleTr,
            titleEn,
            mobile,
            email: person.email,
        }),
        [name, person.lastName, titleTr, titleEn, mobile, person.email],
    );
    const html = useMemo(
        () => buildEmailSignature(signaturePerson, { assetBaseUrl: signatureAssetBaseUrl() }),
        [signaturePerson],
    );

    const missing: string[] = [];
    if (!titleTr) missing.push("Unvan");
    if (titleTr && !titleEn) missing.push("Title (EN)");
    if (!mobile) missing.push("Telefon");
    // Eksik bilgi varken imza indirilemez / kopyalanamaz
    const hasMissing = missing.length > 0;

    async function run(kind: "copy" | "jpeg" | "legal", action: () => Promise<void>, ok: { title: string; description?: string }, failTitle: string) {
        setBusy(kind);
        try {
            await action();
            onNotify({ kind: "success", ...ok });
        } catch (err) {
            onNotify({
                kind: "error",
                title: failTitle,
                description: err instanceof Error ? err.message : undefined,
            });
        } finally {
            setBusy(null);
        }
    }

    const onCopy = () =>
        run(
            "copy",
            () => copySignatureHtml(html),
            {
                title: "İmza kopyalandı",
                description:
                    "Outlook'ta Dosya › Seçenekler › Posta › İmzalar bölümünde yeni imza oluşturup yapıştırın.",
            },
            "İmza kopyalanamadı",
        );

    const onJpeg = () => {
        if (hasMissing) return;
        return run(
            "jpeg",
            () =>
                downloadSignatureJpeg(
                    buildSignatureForJpeg(signaturePerson, signatureAssetBaseUrl()),
                    name,
                ),
            {
                title: "JPEG indirildi",
                description:
                    "Resmi Outlook imzasına ekleyin, KVKK metnini \"Alt metni kopyala\" ile altına yapıştırın.",
            },
            "JPEG oluşturulamadı",
        );
    };

    const onLegal = () =>
        run(
            "legal",
            () => copyPlainText(SIGNATURE_LEGAL_TEXT),
            { title: "KVKK metni kopyalandı", description: "İmza resminin altına yapıştırın." },
            "Metin kopyalanamadı",
        );

    return (
        <section
            id="pc-signature"
            aria-labelledby="pc-signature-title"
            className="scroll-mt-4 overflow-hidden rounded-xl border border-border bg-card shadow-sm"
        >
            <header className="flex min-h-11 flex-wrap items-center justify-between gap-3 border-b border-border bg-accent/25 px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2.5">
                    <span
                        aria-hidden
                        className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-sidebar-primary"
                    >
                        <Signature className="size-3.5" />
                    </span>
                    <h3 id="pc-signature-title" className="shrink-0 text-[14px] font-semibold">
                        E-posta imzası
                    </h3>
                    <p className="truncate text-[11px] text-subtle">
                        Kart bilgilerinden otomatik oluşur
                    </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                    {canEditSignature && (
                        <button
                            type="button"
                            className={headerButtonClass}
                            aria-expanded={editing}
                            onClick={() => setEditing((v) => !v)}
                        >
                            {editing ? (
                                <X className="size-3.5" aria-hidden />
                            ) : (
                                <Pencil className="size-3.5" aria-hidden />
                            )}
                            {editing ? "Kapat" : "Unvan / cep güncelle"}
                        </button>
                    )}
                </div>
            </header>

            {canEditSignature && editing && (
                <div className="border-b border-border bg-secondary/20 px-3.5 py-3">
                    <SignatureInfoForm
                        key={`${profile.jobTitle?.id ?? ""}|${person.phone ?? ""}`}
                        person={toSignatureRow(person, profile)}
                        onSaved={() => {
                            setEditing(false);
                            onNotify({ kind: "success", title: "İmza bilgileri kaydedildi" });
                            onUpdated?.();
                        }}
                    />
                </div>
            )}

            <div className="flex flex-col gap-3 px-3.5 py-3">
                {missing.length > 0 ? (
                    <p className="flex items-start gap-2 rounded-md border border-warning-border bg-warning-muted px-3 py-2 text-[12px] text-warning">
                        <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                        <span>
                            Kartta eksik bilgi var: <strong>{missing.join(", ")}</strong>.
                            Bilgiler tamamlanmadan imza indirilemez.
                        </span>
                    </p>
                ) : (
                    <p className="text-[12px] text-muted-foreground">
                        İmza hazır. Ad, unvan, şirket cebi ve Outlook e-postası kart
                        bilgilerinden alınır; sabit hat herkes için 0 216 450 60 07. JPEG
                        standarttaki gibi 700 piksel; KVKK metni resmin içinde değil, altına
                        yazı olarak eklenir.
                        {mobileSource === "personal" && (
                            <>
                                {" "}
                                <strong className="font-medium text-warning">
                                    Şirket cebi kayıtlı olmadığı için imzada şahsi telefon kullanılıyor.
                                </strong>
                            </>
                        )}
                    </p>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                    <button
                        type="button"
                        className={headerButtonClass}
                        onClick={() => void onJpeg()}
                        disabled={busy !== null || hasMissing}
                        title={hasMissing ? "Eksik bilgiler tamamlanmadan imza indirilemez" : undefined}
                    >
                        <FileImage className="size-3.5" aria-hidden />
                        {busy === "jpeg" ? "Hazırlanıyor…" : "JPEG indir"}
                    </button>
                    <button
                        type="button"
                        className={headerButtonClass}
                        onClick={() => void onLegal()}
                        disabled={busy !== null}
                    >
                        <FileText className="size-3.5" aria-hidden />
                        Alt metni kopyala
                    </button>


                </div>

                <div id="pc-signature-preview" className="overflow-x-auto">
                    <iframe
                        ref={iframeRef}
                        title={`${name} e-posta imzası önizlemesi`}
                        srcDoc={signatureDocument(html)}
                        sandbox="allow-same-origin"
                        className="w-[700px] max-w-none rounded-md border border-border bg-white"
                        style={{ height }}
                        onLoad={() => {
                            const doc = iframeRef.current?.contentDocument;
                            if (doc) setHeight(doc.documentElement.scrollHeight + 4);
                        }}
                    />
                </div>
            </div>
        </section>
    );
}
