"use client";

/**
 * Mail imzam (/mail-imzam): giriş yapan kişinin imzası, hazır JPEG olarak.
 *
 * Bilgiler kişi kartından gelir (ad, unvan, şirket cebi, Outlook e-postası).
 * Sayfa açılınca imza resmi oluşturulur. Unvan ya da şirket cebi eksikse
 * imza oluşturulmaz, kişiye ne eksik olduğu söylenir.
 * KVKK metni resmin içinde değil; altında yazı olarak durur.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
    Check,
    CircleAlert,
    Copy,
    Download,
    Loader2,
    UserRoundX,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { getSessionUser } from "@/lib/auth-storage";
import {
    buildSignatureForJpeg,
    copyPlainText,
    downloadDataUrl,
    renderSignatureJpeg,
    SIGNATURE_LEGAL_TEXT,
    signatureAssetBaseUrl,
    signatureJpegFileName,
} from "@/lib/email-signature";
import { fetchMySignatureData } from "@/lib/my-signature";
import { signaturePhoneOf } from "@/lib/signatures";

type Ready =
    | { kind: "image"; imageUrl: string; fileName: string }
    | { kind: "missing"; missing: string[] };

/**
 * Son hazırlanan imza. Sayfa yeniden kurulduğunda (geliştirme modunda React
 * kurulumu iki kez çalıştırır, oturum tazelenince sayfa yeniden kurulabilir)
 * resim kaybolup yeniden belirmesin diye hemen bununla açılır; yenisi hazır
 * olunca sessizce yerine geçer.
 */
let lastReady: { userId: number | null; ready: Ready } | null = null;

/** Akılda tutulan imza yalnızca aynı kişiye gösterilir */
function cachedFor(userId: number | null): Ready | null {
    return lastReady && lastReady.userId === userId ? lastReady.ready : null;
}

export function MySignatureScreen() {
    const [ready, setReady] = useState<Ready | null>(() =>
        cachedFor(getSessionUser()?.id ?? null),
    );
    const [error, setError] = useState<string | null>(null);
    const requestRef = useRef(0);

    const load = useCallback(async () => {
        // Aynı anda birden fazla hazırlık başlarsa yalnızca en sonuncusu ekrana yazar
        const requestId = ++requestRef.current;
        const userId = getSessionUser()?.id ?? null;
        const show = (next: Ready) => {
            if (requestId !== requestRef.current) return;
            lastReady = { userId, ready: next };
            setReady(next);
        };
        setError(null);
        try {
            const { user, profile } = await fetchMySignatureData();
            const name = `${user.firstName} ${user.lastName}`.trim();
            const titleTr = profile.jobTitle?.nameTr ?? null;
            const titleEn = profile.jobTitle?.nameEn ?? null;

            // Eksik bilgi varsa imza hiç oluşturulmaz
            const missing: string[] = [];
            if (!titleTr) missing.push("Unvan");
            // Şirket cebi yoksa kişi kartındaki şahsi telefon kullanılır
            const mobile = signaturePhoneOf(profile, user.phone).phone;
            if (!mobile) missing.push("Telefon");
            if (missing.length > 0) {
                show({ kind: "missing", missing });
                return;
            }

            const imageUrl = await renderSignatureJpeg(
                buildSignatureForJpeg(
                    {
                        fullName: name,
                        lastName: user.lastName,
                        titleTr,
                        titleEn,
                        mobile,
                        email: user.email,
                    },
                    signatureAssetBaseUrl(),
                ),
            );
            show({ kind: "image", imageUrl, fileName: signatureJpegFileName(name) });
        } catch (err) {
            if (requestId !== requestRef.current) return;
            // Ekranda imza varsa hata yüzünden silinmesin
            if (!cachedFor(userId)) {
                setError(err instanceof Error ? err.message : "İmzanız oluşturulamadı.");
            }
        }
    }, []);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void load();
    }, [load]);

    return (
        <div className="person-card-scale signature-fit flex flex-col gap-3 lg:gap-2 lg:overflow-y-auto">
            <h1 className="text-xl font-semibold tracking-tight md:text-[18px]">Mail imzam</h1>

            {error ? (
                <div
                    role="alert"
                    className="flex flex-col items-start gap-3 rounded-2xl border border-warning-border bg-warning-muted p-5 text-warning"
                >
                    <p className="flex items-start gap-2.5 text-sm">
                        <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                        {error}
                    </p>
                    <Button variant="outline" onClick={() => void load()}>
                        Tekrar dene
                    </Button>
                </div>
            ) : !ready ? (
                <div
                    aria-busy="true"
                    className="flex max-w-[760px] items-center justify-center gap-2 rounded-2xl border border-border bg-card py-24 text-sm text-muted-foreground"
                >
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                    İmzanız hazırlanıyor...
                </div>
            ) : ready.kind === "missing" ? (
                <div
                    role="status"
                    className="flex max-w-[760px] flex-col items-center gap-3 rounded-2xl border border-warning-border bg-warning-muted px-6 py-10 text-center text-warning"
                >
                    <UserRoundX className="size-8" aria-hidden />
                    <p className="text-base font-semibold">
                        Eksik bilgilerden dolayı mail imzanız oluşturulamadı.
                    </p>
                    <p className="text-sm">
                        Kişi kartınızda şu bilgiler eksik:{" "}
                        <strong>{ready.missing.join(", ")}</strong>.
                    </p>
                    <p className="text-sm">
                        Lütfen ilgili yetkiliyle iletişime geçin. Bilgileriniz tamamlanınca
                        imzanız burada otomatik olarak oluşacak.
                    </p>
                </div>
            ) : (
                <SignatureCard imageUrl={ready.imageUrl} fileName={ready.fileName} />
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */

/**
 * Solda imza resmi (ekrana sığacak kadar büyük), sağda adım adım
 * yapılacaklar: resmi indir, KVKK metnini kopyala, Outlook'a ekle.
 * Mail İmzaları sayfası da kullanır: orada adımlar resmin altında durur (stacked).
 */
export function SignatureCard({
    imageUrl,
    fileName,
    alt = "E-posta imzam",
    stacked = false,
}: {
    imageUrl: string;
    fileName: string;
    alt?: string;
    stacked?: boolean;
}) {
    const [copied, setCopied] = useState(false);
    const [failed, setFailed] = useState(false);

    async function onCopy() {
        setFailed(false);
        try {
            await copyPlainText(SIGNATURE_LEGAL_TEXT);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setFailed(true);
        }
    }

    return (
        <div
            className={
                stacked
                    ? "flex flex-col gap-4"
                    : "grid items-start gap-4 lg:gap-2.5 xl:grid-cols-[minmax(0,1fr)_360px]"
            }
        >
            {/* İmza */}
            <section className="flex justify-center rounded-2xl border border-border bg-card p-4 shadow-sm sm:p-6 lg:p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data: adresli, üretilmiş resim */}
                <img
                    src={imageUrl}
                    alt={alt}
                    width={700}
                    className="block h-auto rounded-md bg-white shadow-md ring-1 ring-border"
                    // Ekran yüksekliğine göre büyür/küçülür: sayfa aşağı kaymaz
                    style={{ width: "min(100%, 900px, calc((100dvh - 260px) * 1.86))" }}
                />
            </section>

            {/* Adımlar */}
            <aside
                className={
                    stacked ? "grid items-start gap-3 lg:grid-cols-3" : "flex flex-col gap-3"
                }
            >
                <Step number={1} title="İmza resmini indirin">
                    <Button
                        type="button"
                        className="h-10 w-full gap-1.5"
                        onClick={() => downloadDataUrl(imageUrl, fileName)}
                    >
                        <Download className="size-4" aria-hidden />
                        Resmi indir
                    </Button>
                </Step>

                <Step number={2} title="KVKK metnini kopyalayın">
                    <p className="max-h-28 overflow-y-auto rounded-md border border-border bg-secondary/40 px-3 py-2 text-justify text-[11px] leading-snug text-muted-foreground">
                        {SIGNATURE_LEGAL_TEXT}
                    </p>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-10 w-full gap-1.5"
                        onClick={() => void onCopy()}
                    >
                        {copied ? (
                            <Check className="size-4 text-emerald-600" aria-hidden />
                        ) : (
                            <Copy className="size-4" aria-hidden />
                        )}
                        {copied ? "Kopyalandı" : "Metni kopyala"}
                    </Button>
                    {failed && (
                        <p role="alert" className="text-[12px] text-red-600">
                            Kopyalanamadı. Metni fareyle seçip Ctrl+C ile kopyalayın.
                        </p>
                    )}
                </Step>

                <Step number={3} title="Outlook'a ekleyin">
                    <p className="text-[13px] leading-relaxed text-muted-foreground">
                        <strong className="text-foreground">Dosya › Seçenekler › Posta › İmzalar</strong>{" "}
                        bölümünde yeni imza oluşturun. Önce resmi ekleyin, hemen altına KVKK
                        metnini yapıştırıp kaydedin.
                    </p>
                </Step>
            </aside>
        </div>
    );
}

function Step({
    number,
    title,
    children,
}: {
    number: number;
    title: string;
    children: React.ReactNode;
}) {
    return (
        <section className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4 shadow-sm">
            <h2 className="flex items-center gap-2.5 text-sm font-semibold">
                <span
                    aria-hidden
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-[12px] font-semibold text-primary-foreground"
                >
                    {number}
                </span>
                {title}
            </h2>
            {children}
        </section>
    );
}
