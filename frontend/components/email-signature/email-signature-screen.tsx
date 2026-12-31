"use client";

/**
 * Kişinin e-posta imzası sayfası: /kisiler/[id]/imza
 *
 * Kişi kartındaki bilgilerden (Ad Soyad, Unvan, Title (EN), şirket cebi,
 * Outlook e-postası) şirket standardındaki imzayı üretir. Kişi kartı
 * dosyalarına dokunmaz; verileri aynı API'lerden kendisi okur.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { ArrowLeft, CircleAlert, CircleCheck, Copy, Download, FileImage, FileText, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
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
import { fetchProfile, type PersonnelProfile } from "@/lib/personnel";
import { fetchUsers, fullName, type Person } from "@/lib/users";

type Status = { kind: "success" | "error"; text: string } | null;

/* ------------------------------------------------------------------ */
/* Sayfa                                                               */
/* ------------------------------------------------------------------ */

export function EmailSignatureScreen() {
    const params = useParams<{ id: string }>();
    const userId = Number(params.id);
    const pathname = usePathname();
    // /kisiler/75/imza -> /kisiler/75
    const backHref = pathname.replace(/\/imza\/?$/, "") || "/";

    const [person, setPerson] = useState<Person | null>(null);
    const [profile, setProfile] = useState<PersonnelProfile | null>(null);
    const [loadError, setLoadError] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoadError(null);
        try {
            const [users, prof] = await Promise.all([fetchUsers(), fetchProfile(userId)]);
            const found = users.find((u) => u.id === userId) ?? null;
            if (!found) throw new Error("Kişi bulunamadı.");
            setPerson(found);
            setProfile(prof);
        } catch (err) {
            setLoadError(err instanceof Error ? err.message : "Kişi yüklenemedi.");
        }
    }, [userId]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    return (
        <div className="person-card-scale flex flex-col gap-4">
            <Link
                href={backHref}
                className="inline-flex w-fit items-center gap-1.5 rounded-md py-1 pr-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                <ArrowLeft className="size-4" aria-hidden />
                Kişi kartı
            </Link>

            {loadError ? (
                <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-warning-border border-l-4 bg-warning-muted px-4 py-3 text-sm text-warning"
                >
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span className="flex-1">{loadError}</span>
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            ) : !person || !profile ? (
                <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-card py-24 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    İmza hazırlanıyor...
                </div>
            ) : (
                <SignatureCard person={person} profile={profile} />
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* İmza kartı                                                          */
/* ------------------------------------------------------------------ */

function SignatureCard({ person, profile }: { person: Person; profile: PersonnelProfile }) {
    const iframeRef = useRef<HTMLIFrameElement>(null);
    const [height, setHeight] = useState(560);
    const [copying, setCopying] = useState(false);
    const [status, setStatus] = useState<Status>(null);

    const name = fullName(person);
    const titleTr = profile.jobTitle?.nameTr ?? null;
    const titleEn = profile.jobTitle?.nameEn ?? null;

    const html = useMemo(
        () =>
            buildEmailSignature(
                {
                    fullName: name,
                    lastName: person.lastName,
                    titleTr,
                    titleEn,
                    mobile: person.phone,
                    email: person.email,
                },
                { assetBaseUrl: signatureAssetBaseUrl() },
            ),
        [name, person.lastName, titleTr, titleEn, person.phone, person.email],
    );

    const previewDoc = signatureDocument(html);

    const missing: string[] = [];
    if (!titleTr) missing.push("Unvan");
    if (titleTr && !titleEn) missing.push("Title (EN)");
    if (!person.phone) missing.push("Şirket cep");
    // Eksik bilgi varken imza indirilemez / kopyalanamaz
    const hasMissing = missing.length > 0;

    async function onCopy() {
        if (hasMissing) return;
        setCopying(true);
        try {
            await copySignatureHtml(html);
            setStatus({
                kind: "success",
                text: "İmza kopyalandı. Outlook'ta Dosya › Seçenekler › Posta › İmzalar bölümünde yeni imza oluşturup yapıştırın.",
            });
        } catch (err) {
            setStatus({
                kind: "error",
                text: `İmza kopyalanamadı. ${err instanceof Error ? err.message : ""}`.trim(),
            });
        } finally {
            setCopying(false);
        }
    }

    async function onJpeg() {
        if (hasMissing) return;
        setCopying(true);
        try {
            await downloadSignatureJpeg(
                buildSignatureForJpeg(
                    {
                        fullName: name,
                        lastName: person.lastName,
                        titleTr,
                        titleEn,
                        mobile: person.phone,
                        email: person.email,
                    },
                    signatureAssetBaseUrl(),
                ),
                name,
            );
            setStatus({
                kind: "success",
                text: "JPEG indirildi. Resmi Outlook imzasına ekleyin, KVKK metnini \"Alt metni kopyala\" ile altına yapıştırın.",
            });
        } catch (err) {
            setStatus({
                kind: "error",
                text: `JPEG oluşturulamadı. ${err instanceof Error ? err.message : ""}`.trim(),
            });
        } finally {
            setCopying(false);
        }
    }

    async function onLegal() {
        try {
            await copyPlainText(SIGNATURE_LEGAL_TEXT);
            setStatus({ kind: "success", text: "KVKK metni kopyalandı. İmza resminin altına yapıştırın." });
        } catch (err) {
            setStatus({
                kind: "error",
                text: `Metin kopyalanamadı. ${err instanceof Error ? err.message : ""}`.trim(),
            });
        }
    }

    function onDownload() {
        downloadSignatureHtml(html, name);
    }

    return (
        <section className="rounded-lg border border-border bg-card shadow-sm">
            <header className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col">
                    <h1 className="text-lg font-semibold leading-tight md:text-[18px] tracking-tight">
                        {name} · E-posta imzası
                    </h1>
                    <p className="text-[13px] text-muted-foreground">
                        Kişi kartındaki bilgilerden otomatik oluşur. Kart güncellenince imza da
                        güncellenir.
                    </p>
                </div>
                <Button type="button" size="sm" className="h-8 gap-1.5 md:text-xs" onClick={() => void onJpeg()}
                    disabled={copying || hasMissing}
                    title={hasMissing ? "Eksik bilgiler tamamlanmadan imza indirilemez" : undefined}
                >
                    <FileImage className="size-3.5" aria-hidden />
                    JPEG indir
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 md:text-xs" onClick={() => void onLegal()}>
                    <FileText className="size-3.5" aria-hidden />
                    Alt metni kopyala
                </Button>
        
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 md:text-xs"
                    onClick={() => void onCopy()}
                    disabled={copying || hasMissing}
                    title={hasMissing ? "Eksik bilgiler tamamlanmadan imza kopyalanamaz" : undefined}
                >
                    <Copy className="size-3.5" aria-hidden />
                    İmzayı kopyala
                </Button>
            </header>

            {status && (
                <p
                    role={status.kind === "error" ? "alert" : "status"}
                    className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-border px-3 py-2 text-[13px]"
                >
                    {status.kind === "success" ? (
                        <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                    ) : (
                        <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
                    )}
                    <span>{status.text}</span>
                </p>
            )}

            {missing.length > 0 && (
                <p className="mx-4 mt-3 flex items-start gap-2 rounded-md border border-warning-border bg-warning-muted px-3 py-2 text-[13px] text-warning">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                        Kartta eksik bilgi var: <strong>{missing.join(", ")}</strong>. Bilgiler
                        tamamlanmadan imza indirilemez. Kişi kartından doldurabilirsiniz.
                    </span>
                </p>
            )}

            <div className="overflow-x-auto p-4">
                <iframe
                    ref={iframeRef}
                    title={`${name} e-posta imzası önizlemesi`}
                    srcDoc={previewDoc}
                    sandbox="allow-same-origin"
                    className="w-[700px] max-w-none rounded-md border border-border bg-white"
                    style={{ height }}
                    onLoad={() => {
                        const doc = iframeRef.current?.contentDocument;
                        if (doc) setHeight(doc.documentElement.scrollHeight + 4);
                    }}
                />
            </div>
        </section>
    );
}
