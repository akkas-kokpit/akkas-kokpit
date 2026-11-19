"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Upload } from "lucide-react";

import {
    DOCUMENT_ACCEPT,
    DOCUMENT_MAX_SIZE,
    assignAsset,
    disposeAsset,
    returnAsset,
    returnAssetFromService,
    sendAssetToService,
    uploadAssetEventReport,
    type AssetDetail,
    type AssetListItem,
} from "@/lib/personnel";
import { fetchUsers, fullName, type Person } from "@/lib/users";

import {
    FormError,
    Modal,
    buttonClass,
    dateLabel,
    inputClass,
    primaryButtonClass,
    readableError,
    textAreaClass,
    today,
} from "./asset-ui";

export type AssetActionKind = "assign" | "return" | "service" | "serviceReturn" | "dispose";

type Props = {
    kind: AssetActionKind;
    asset: AssetListItem;
    onClose: () => void;
    /**
     * İşlem kaydedildi. replace: iadede "yerine yeni cihaz verilecek" seçildi;
     * ekran Yeni Zimmet penceresini aynı kişi için açar.
     */
    onDone: (
        message: string,
        asset: AssetDetail,
        options?: { warning?: string; replace?: { userId: number; userName: string } },
    ) => void;
};

/** İmha butonu: kırmızı, geri alınamaz işlem */
const dangerButtonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60";

const TITLES: Record<AssetActionKind, string> = {
    assign: "Zimmetle",
    return: "İade Al",
    service: "Servise Gönder",
    serviceReturn: "Servisten Al",
    dispose: "İmha Et",
};

const SUBMIT: Record<AssetActionKind, string> = {
    assign: "Zimmetle",
    return: "İadeyi Kaydet",
    service: "Servise Gönder",
    serviceReturn: "Kaydet",
    dispose: "İmha Et",
};

/** Cihazın durumunu değiştiren işlemler: zimmetle, iade al, servise gönder, servisten al, imha et */
export function AssetActionDialog({ kind, asset, onClose, onDone }: Props) {
    const [date, setDate] = useState(today());
    const [note, setNote] = useState(kind === "service" || kind === "dispose" ? asset.faultNote ?? "" : "");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Zimmetle
    const [userId, setUserId] = useState("");
    const [people, setPeople] = useState<Person[]>([]);
    const [peopleLoading, setPeopleLoading] = useState(kind === "assign");

    // İade al
    const [faulty, setFaulty] = useState(false);
    const [replace, setReplace] = useState(false);

    // İade ve imha tutanağı (isteğe bağlı)
    const [file, setFile] = useState<File | null>(null);

    // Servis
    const [vendor, setVendor] = useState("");
    const [expectedAt, setExpectedAt] = useState("");
    const [ticketNo, setTicketNo] = useState("");
    const [fixed, setFixed] = useState(true);

    useEffect(() => {
        if (kind !== "assign") return;
        let cancelled = false;
        fetchUsers()
            .then((users) => {
                if (cancelled) return;
                setPeople(
                    users
                        .filter((u) => u.isActive)
                        .sort((a, b) => fullName(a).localeCompare(fullName(b), "tr")),
                );
            })
            .catch((e) => !cancelled && setError(readableError(e)))
            .finally(() => !cancelled && setPeopleLoading(false));
        return () => {
            cancelled = true;
        };
    }, [kind]);

    const label = `${asset.brand} ${asset.model}`;
    const subtitle =
        kind === "return" && asset.holder
            ? `${label} · ${asset.holder.fullName} · ${dateLabel(asset.assignedAt)}'den beri`
            : kind === "serviceReturn" && asset.service
                ? `${label} · ${asset.service.vendor ?? "Servis"} · ${dateLabel(asset.service.sentAt)}'de gönderildi`
                : label;

    async function save() {
        if (saving) return;
        setError(null);
        if (!date) return setError("Tarih seçilmedi.");

        const trimmedNote = note.trim() || null;
        if (file && file.size > DOCUMENT_MAX_SIZE) return setError("Tutanak dosyası 10 MB'tan büyük olamaz.");
        setSaving(true);
        try {
            if (kind === "assign") {
                if (!userId) return setError("Personel seçilmedi.");
                const saved = await assignAsset(asset.id, { userId: Number(userId), date, note: trimmedNote });
                onDone(`${label} zimmetlendi.`, saved);
            } else if (kind === "return") {
                const holder = asset.holder;
                let saved = await returnAsset(asset.id, { date, faulty, note: trimmedNote });
                let warning: string | undefined;
                const returnEvent = saved.events.find((e) => e.type === "RETURNED");
                if (file && returnEvent) {
                    try {
                        saved = await uploadAssetEventReport(saved.id, returnEvent.id, file);
                    } catch (e) {
                        warning = `İade tutanağı yüklenemedi: ${readableError(e)}`;
                    }
                }
                onDone(faulty ? `${label} arızalı olarak iade alındı.` : `${label} iade alındı, depoya girdi.`, saved, {
                    warning,
                    replace: replace && holder ? { userId: holder.id, userName: holder.fullName } : undefined,
                });
            } else if (kind === "service") {
                if (!vendor.trim()) return setError("Servis firması zorunludur.");
                if (expectedAt && expectedAt < date) return setError("Tahmini dönüş, gönderim tarihinden önce olamaz.");
                const saved = await sendAssetToService(asset.id, {
                    date,
                    vendor: vendor.trim(),
                    expectedAt: expectedAt || null,
                    ticketNo: ticketNo.trim() || null,
                    note: trimmedNote,
                });
                onDone(`${label} servise gönderildi.`, saved);
            } else if (kind === "serviceReturn") {
                const saved = await returnAssetFromService(asset.id, { date, fixed, note: trimmedNote });
                onDone(fixed ? `${label} servisten döndü, depoya girdi.` : `${label} servisten döndü, hâlâ arızalı.`, saved);
            } else {
                if (!trimmedNote) return setError("İmha sebebi zorunludur.");
                let saved = await disposeAsset(asset.id, { date, reason: trimmedNote });
                let warning: string | undefined;
                const disposeEvent = saved.events.find((e) => e.type === "DISPOSED");
                if (file && disposeEvent) {
                    try {
                        saved = await uploadAssetEventReport(saved.id, disposeEvent.id, file);
                    } catch (e) {
                        warning = `İmha tutanağı yüklenemedi: ${readableError(e)}`;
                    }
                }
                onDone(`${label} imha edildi.`, saved, { warning });
            }
        } catch (e) {
            setError(readableError(e));
        } finally {
            setSaving(false);
        }
    }

    const dateLabelText =
        kind === "assign"
            ? "Teslim tarihi"
            : kind === "return"
                ? "İade tarihi"
                : kind === "service"
                    ? "Gönderim tarihi"
                    : kind === "dispose"
                        ? "İmha tarihi"
                        : "Dönüş tarihi";

    const noteLabel =
        kind === "dispose"
            ? "İmha sebebi *"
            : (kind === "return" && faulty) || kind === "service"
                ? "Arıza açıklaması"
                : "Not";

    return (
        <Modal
            title={TITLES[kind]}
            subtitle={subtitle}
            busy={saving}
            onClose={onClose}
            onSubmit={() => void save()}
            footer={
                <>
                    <button type="button" className={buttonClass} disabled={saving} onClick={onClose}>
                        Vazgeç
                    </button>
                    <button
                        type="submit"
                        className={kind === "dispose" ? dangerButtonClass : primaryButtonClass}
                        disabled={saving}
                    >
                        {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                        {SUBMIT[kind]}
                    </button>
                </>
            }
        >
            {kind === "assign" && (
                <label className="block space-y-1 text-xs font-medium">
                    Personel *
                    <select autoFocus className={inputClass} value={userId} disabled={peopleLoading} onChange={(e) => setUserId(e.target.value)}>
                        <option value="">{peopleLoading ? "Personel listesi yükleniyor..." : "Personel seçin…"}</option>
                        {people.map((p) => (
                            <option key={p.id} value={p.id}>
                                {fullName(p)}
                            </option>
                        ))}
                    </select>
                </label>
            )}

            {kind === "service" && (
                <label className="block space-y-1 text-xs font-medium">
                    Servis firması *
                    <input autoFocus className={inputClass} maxLength={150} value={vendor} onChange={(e) => setVendor(e.target.value)} placeholder="ör. ABC Teknik Servis" />
                </label>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium">
                    {dateLabelText} *
                    <input type="date" className={inputClass} max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
                {kind === "service" && (
                    <label className="space-y-1 text-xs font-medium">
                        Tahmini dönüş
                        <input type="date" className={inputClass} min={date || undefined} value={expectedAt} onChange={(e) => setExpectedAt(e.target.value)} />
                    </label>
                )}
            </div>

            {kind === "return" && (
                <fieldset className="space-y-2">
                    <legend className="mb-1 text-xs font-medium">Cihaz hangi durumda? *</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <ChoiceCard
                            name="return-state"
                            checked={!faulty}
                            onChange={() => setFaulty(false)}
                            title="Sağlam"
                            hint="Depoya alınır, tekrar verilebilir"
                        />
                        <ChoiceCard
                            name="return-state"
                            checked={faulty}
                            onChange={() => setFaulty(true)}
                            title="Arızalı"
                            hint="Kullanımdan çekilir, servise gönderilebilir"
                            danger
                        />
                    </div>
                </fieldset>
            )}

            {kind === "serviceReturn" && (
                <fieldset className="space-y-2">
                    <legend className="mb-1 text-xs font-medium">Sonuç *</legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <ChoiceCard name="service-result" checked={fixed} onChange={() => setFixed(true)} title="Tamir edildi" hint="Depoya alınır, tekrar verilebilir" />
                        <ChoiceCard name="service-result" checked={!fixed} onChange={() => setFixed(false)} title="Tamir edilemedi" hint="Arızalı olarak kalır" danger />
                    </div>
                </fieldset>
            )}

            {kind === "service" && (
                <label className="block space-y-1 text-xs font-medium">
                    Servis fiş / takip no
                    <input className={inputClass} maxLength={100} value={ticketNo} onChange={(e) => setTicketNo(e.target.value)} placeholder="ör. SRV-20431" />
                </label>
            )}

            {kind === "dispose" && (
                <div className="flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                    <span>
                        Cihaz kullanımdan tamamen çıkar ve bu işlem geri alınamaz. Kayıt silinmez: cihaz
                        &quot;İmha edilenler&quot; filtresinde, tüm geçmişiyle birlikte görünmeye devam eder.
                    </span>
                </div>
            )}

            <label className="block space-y-1 text-xs font-medium">
                {noteLabel}
                <textarea
                    className={textAreaClass}
                    maxLength={2000}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={kind === "dispose" ? "ör. Anakart arızası, tamiri ekonomik değil" : undefined}
                />
            </label>

            {kind === "return" && (
                <>
                    <label className="flex cursor-pointer items-start gap-3 rounded-md bg-violet-50 p-3 text-sm dark:bg-violet-950/40">
                        <input type="checkbox" className="mt-0.5" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                        <span>
                            <span className="block font-medium">Yerine yeni cihaz verilecek</span>
                            <span className="block text-xs text-muted-foreground">
                                Kaydettikten sonra {asset.holder?.fullName ?? "aynı personel"} için Yeni Zimmet penceresi açılır; iki kayıt birbirine bağlanır.
                            </span>
                        </span>
                    </label>
                    <ReportPicker label="İade tutanağı" file={file} onChange={setFile} />
                </>
            )}

            {kind === "dispose" && <ReportPicker label="İmha tutanağı" file={file} onChange={setFile} />}

            <FormError message={error} />
        </Modal>
    );
}

/** Kaydederken birlikte yüklenecek tutanak (isteğe bağlı) */
function ReportPicker({ label, file, onChange }: { label: string; file: File | null; onChange: (file: File | null) => void }) {
    return (
        <div className="space-y-1 text-xs font-medium">
            {label}
            <label className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-border bg-secondary/30 px-4 py-3 hover:bg-secondary/60">
                <Upload className="size-4 text-muted-foreground" aria-hidden />
                <span className="text-sm font-medium">{file ? file.name : "Dosya seçin"}</span>
                <span className="font-normal text-muted-foreground">İsteğe bağlı · sonradan da yüklenebilir</span>
                <input type="file" className="sr-only" accept={DOCUMENT_ACCEPT} onChange={(e) => onChange(e.target.files?.[0] ?? null)} />
            </label>
        </div>
    );
}

function ChoiceCard({
    name,
    checked,
    onChange,
    title,
    hint,
    danger,
}: {
    name: string;
    checked: boolean;
    onChange: () => void;
    title: string;
    hint: string;
    danger?: boolean;
}) {
    const active = checked
        ? danger
            ? "border-red-500 bg-red-50 dark:bg-red-950/40"
            : "border-primary bg-secondary/50"
        : "border-border";
    return (
        <label className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-3 text-sm ${active}`}>
            <input type="radio" name={name} className="mt-0.5" checked={checked} onChange={onChange} />
            <span>
                <span className={`block font-medium ${checked && danger ? "text-red-700 dark:text-red-400" : ""}`}>{title}</span>
                <span className="block text-xs text-muted-foreground">{hint}</span>
            </span>
        </label>
    );
}