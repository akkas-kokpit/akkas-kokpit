"use client";

import { useEffect, useRef, useState } from "react";
import { Download, Eye, FileText, FileUp, Image as ImageIcon, Loader2, Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
    canPreviewDocument, deleteDocument, DOCUMENT_ACCEPT, DOCUMENT_MAX_SIZE,
    DOCUMENT_TYPE_LABELS, fetchDocumentBlob, formatFileSize, uploadDocument,
    type PersonnelDocument, type PersonnelDocumentType,
} from "@/lib/personnel";
import { formatDate, InputField, MiniButton, Section, SelectInput, TextInput } from "../person-card-ui";
import { DateField, todayIso, ymdToIso, todayYmd, addDays } from "./date-field";

const options = <T extends string>(labels: Record<T, string>) =>
    (Object.keys(labels) as T[]).map(value => ({ value, label: labels[value] }));
const errMsg = (err: unknown, fallback: string) =>
    err instanceof Error && err.message ? err.message : fallback;

export function StatusChip({
    tone,
    children,
}: {
    tone: "ok" | "muted" | "danger";
    children: React.ReactNode;
}) {
    return (
        <span
            className={cn(
                "inline-flex items-center gap-1 rounded-full px-2 text-[11px] font-medium leading-5",
                tone === "ok" &&
                "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400",
                tone === "muted" && "bg-secondary text-muted-foreground",
                tone === "danger" &&
                "bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400",
            )}
        >
            <span
                aria-hidden
                className={cn(
                    "size-1.5 rounded-full",
                    tone === "ok" && "bg-emerald-500",
                    tone === "muted" && "bg-subtle",
                    tone === "danger" && "bg-red-500",
                )}
            />
            {children}
        </span>
    );
}

/* ----------------------------- Evraklar ---------------------------- */

type DocumentDraft = {
    type: PersonnelDocumentType | "";
    title: string;
    validUntil: string;
    file: File | null;
};

const EMPTY_DOCUMENT_DRAFT: DocumentDraft = {
    type: "",
    title: "",
    validUntil: "",
    file: null,
};

const ACCEPTED_EXTENSIONS = DOCUMENT_ACCEPT.split(",");

/** Sabit boş liste: her çizimde yeni [] oluşup listeyi sıfırlamasın */
export const NO_DOCUMENTS: PersonnelDocument[] = [];

function checkDocumentFile(file: File): string | null {
    const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
        return "Yalnızca PDF, Word ve görsel dosyaları yüklenebilir.";
    }
    if (file.size > DOCUMENT_MAX_SIZE) return "Dosya 10 MB'tan büyük olamaz.";
    return null;
}

/** Süresi geçmiş: kırmızı, 30 gün içinde dolacak: sarı */
function validityTone(validUntil: string): "ok" | "muted" | "danger" {
    const today = todayIso();
    if (validUntil < today) return "danger";
    const soon = ymdToIso(addDays(todayYmd(), 30));
    return validUntil <= soon ? "muted" : "ok";
}

/**
 * Özlük evrakları. Bu bölüm yalnızca hassas bilgileri görebilen (Admin)
 * kullanıcıya gösterilir; backend de yükleme, açma ve silmeyi Admin'e kısıtlar.
 */
export function DocumentsSection({
    userId,
    documents,
}: {
    userId: number;
    documents: PersonnelDocument[];
}) {
    const [items, setItems] = useState(documents);
    const [draft, setDraft] = useState<DocumentDraft | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [confirmId, setConfirmId] = useState<number | null>(null);
    const [openingId, setOpeningId] = useState<number | null>(null);
    const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);

    // Profil yeniden yüklenince listeyi güncelle
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setItems(documents);
    }, [documents]);

    function openForm() {
        setDraft(EMPTY_DOCUMENT_DRAFT);
        setError(null);
        setConfirmId(null);
    }

    function closeForm() {
        setDraft(null);
        setError(null);
    }

    async function save() {
        if (!draft) return;
        if (!draft.type) return setError("Evrak türünü seçin.");
        if (draft.type === "OTHER" && !draft.title.trim()) {
            return setError("\"Diğer\" seçildiğinde evrak adını yazın.");
        }
        if (!draft.file) return setError("Yüklenecek dosyayı seçin.");
        const fileError = checkDocumentFile(draft.file);
        if (fileError) return setError(fileError);

        setBusy(true);
        setError(null);
        try {
            const row = await uploadDocument(userId, {
                file: draft.file,
                type: draft.type,
                title: draft.title.trim() || null,
                validUntil: draft.validUntil || null,
            });
            setItems((list) => [row, ...list]);
            closeForm();
        } catch (err) {
            setError(errMsg(err, "Evrak yüklenemedi."));
        } finally {
            setBusy(false);
        }
    }

    async function remove(id: number) {
        setBusy(true);
        try {
            await deleteDocument(userId, id);
            setItems((list) => list.filter((d) => d.id !== id));
            setConfirmId(null);
        } catch (err) {
            setRowError({ id, message: errMsg(err, "Evrak silinemedi.") });
        } finally {
            setBusy(false);
        }
    }

    async function openDocument(doc: PersonnelDocument) {
        const preview = canPreviewDocument(doc.mimeType);
        // Sekme tıklama anında açılır; beklemeden sonra açılırsa tarayıcı engeller.
        const tab = preview ? window.open("", "_blank") : null;

        setOpeningId(doc.id);
        setRowError(null);
        try {
            const blob = await fetchDocumentBlob(userId, doc.id);
            const url = URL.createObjectURL(blob);

            if (tab) {
                tab.location.href = url;
            } else {
                const link = document.createElement("a");
                link.href = url;
                link.download = doc.fileName;
                document.body.appendChild(link);
                link.click();
                link.remove();
            }
            setTimeout(() => URL.revokeObjectURL(url), 60_000);
        } catch (err) {
            tab?.close();
            setRowError({ id: doc.id, message: errMsg(err, "Evrak açılamadı.") });
        } finally {
            setOpeningId(null);
        }
    }

    return (
        <Section
            id="pc-documents"
            title="Evraklar"
            description="PDF, Word veya görsel, en fazla 10 MB. Açma, yükleme ve silme kayda geçer."
            canEdit={draft === null}
            addLabel="Evrak yükle"
            addIcon={FileUp}
            onAdd={openForm}
        >
            <div className="flex flex-col divide-y divide-secondary">
                {draft && (
                    <DocumentForm
                        draft={draft}
                        setDraft={setDraft}
                        error={error}
                        busy={busy}
                        onCancel={closeForm}
                        onSave={() => void save()}
                    />
                )}

                {items.length === 0 && !draft && (
                    <p className="py-2 text-sm text-muted-foreground">Henüz evrak yüklenmedi.</p>
                )}

                {items.map((doc) => {
                    const isImage = doc.mimeType.startsWith("image/");
                    const DocIcon = isImage ? ImageIcon : FileText;
                    const preview = canPreviewDocument(doc.mimeType);

                    return (
                        <div
                            key={doc.id}
                            className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2 first:pt-0 last:pb-0"
                        >
                            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                                <DocIcon className="size-4" aria-hidden />
                            </span>

                            <div className="flex min-w-[200px] flex-1 flex-col">
                                <span className="text-sm font-medium">
                                    {doc.type === "OTHER" && doc.title
                                        ? doc.title
                                        : DOCUMENT_TYPE_LABELS[doc.type]}
                                    {doc.type !== "OTHER" && doc.title && (
                                        <span className="font-normal text-muted-foreground"> · {doc.title}</span>
                                    )}
                                </span>
                                <span className="truncate text-xs text-subtle" title={doc.fileName}>
                                    {doc.fileName} · {formatFileSize(doc.size)} · {doc.uploadedBy.fullName},{" "}
                                    {formatDate(doc.createdAt.slice(0, 10))}
                                </span>
                                {rowError?.id === doc.id && (
                                    <span className="text-xs text-red-600 dark:text-red-400">{rowError.message}</span>
                                )}
                            </div>

                            {doc.validUntil && (
                                <StatusChip tone={validityTone(doc.validUntil)}>
                                    {doc.validUntil < todayIso() ? "Süresi doldu" : "Geçerli"}:{" "}
                                    {formatDate(doc.validUntil)}
                                </StatusChip>
                            )}

                            {confirmId === doc.id ? (
                                <div className="flex items-center gap-1.5">
                                    <span className="text-xs text-muted-foreground">Evrak silinsin mi?</span>
                                    <Button type="button" size="sm" variant="outline" className="h-7" onClick={() => setConfirmId(null)} disabled={busy}>
                                        Vazgeç
                                    </Button>
                                    <Button
                                        type="button"
                                        size="sm"
                                        className="h-7 bg-red-600 text-white hover:bg-red-700"
                                        onClick={() => void remove(doc.id)}
                                        disabled={busy}
                                    >
                                        Sil
                                    </Button>
                                </div>
                            ) : (
                                <div className="flex items-center gap-0.5">
                                    <MiniButton
                                        label={preview ? "Görüntüle" : "İndir"}
                                        onClick={() => void openDocument(doc)}
                                    >
                                        {openingId === doc.id ? (
                                            <Loader2 className="size-3.5 animate-spin" aria-hidden />
                                        ) : preview ? (
                                            <Eye className="size-3.5" aria-hidden />
                                        ) : (
                                            <Download className="size-3.5" aria-hidden />
                                        )}
                                    </MiniButton>
                                    <MiniButton
                                        label="Sil"
                                        danger
                                        onClick={() => {
                                            setConfirmId(doc.id);
                                            setRowError(null);
                                        }}
                                    >
                                        <Trash2 className="size-3.5" aria-hidden />
                                    </MiniButton>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </Section>
    );
}

function DocumentForm({
    draft,
    setDraft,
    error,
    busy,
    onCancel,
    onSave,
}: {
    draft: DocumentDraft;
    setDraft: React.Dispatch<React.SetStateAction<DocumentDraft | null>>;
    error: string | null;
    busy: boolean;
    onCancel: () => void;
    onSave: () => void;
}) {
    const fileInput = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const up = <K extends keyof DocumentDraft>(k: K, v: DocumentDraft[K]) =>
        setDraft((d) => (d ? { ...d, [k]: v } : d));

    const fileError = draft.file ? checkDocumentFile(draft.file) : null;
    const isOther = draft.type === "OTHER";

    return (
        <div
            className={cn(
                "my-1 flex flex-col gap-2.5 rounded-lg bg-secondary/40 p-2.5 outline-2 outline-offset-[-2px] outline-transparent",
                dragging && "outline-dashed outline-ring",
            )}
            onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files[0];
                if (file) up("file", file);
            }}
        >
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <InputField label="Evrak türü">
                    {({ id }) => (
                        <SelectInput
                            id={id}
                            value={draft.type}
                            onChange={(v) => up("type", v as PersonnelDocumentType | "")}
                            options={options(DOCUMENT_TYPE_LABELS)}
                        />
                    )}
                </InputField>
                <InputField label={isOther ? "Evrak adı" : "Açıklama (isteğe bağlı)"}>
                    {({ id }) => (
                        <TextInput
                            id={id}
                            maxLength={120}
                            placeholder={isOther ? "Örn. Askerlik durum belgesi" : ""}
                            value={draft.title}
                            onChange={(v) => up("title", v)}
                        />
                    )}
                </InputField>
                <InputField label="Geçerlilik tarihi (varsa)">
                    {({ id }) => (
                        <DateField id={id} value={draft.validUntil} onChange={(v) => up("validUntil", v)} />
                    )}
                </InputField>
            </div>

            <div className="flex flex-wrap items-center gap-2">
                <input
                    ref={fileInput}
                    type="file"
                    accept={DOCUMENT_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) up("file", file);
                        e.target.value = "";
                    }}
                />
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1.5"
                    onClick={() => fileInput.current?.click()}
                    disabled={busy}
                >
                    <Paperclip className="size-3.5" aria-hidden />
                    {draft.file ? "Başka dosya seç" : "Dosya seç"}
                </Button>
                {draft.file ? (
                    <span className={cn("min-w-0 truncate text-xs", fileError ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>
                        {draft.file.name} · {formatFileSize(draft.file.size)}
                        {fileError && ` · ${fileError}`}
                    </span>
                ) : (
                    <span className="text-xs text-subtle">ya da dosyayı buraya sürükleyin</span>
                )}
            </div>

            <FormFooter error={error} busy={busy} onCancel={onCancel} onSave={onSave} />
        </div>
    );
}

function FormFooter({
    error,
    busy,
    onCancel,
    onSave,
}: {
    error: string | null;
    busy: boolean;
    onCancel: () => void;
    onSave: () => void;
}) {
    return (
        <div className="flex flex-wrap items-center justify-end gap-2">
            {error && (
                <p className="mr-auto text-xs text-red-600 dark:text-red-400">{error}</p>
            )}
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={onCancel} disabled={busy}>
                Vazgeç
            </Button>
            <Button type="button" size="sm" className="h-8 gap-1.5" onClick={onSave} disabled={busy}>
                {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
                Kaydet
            </Button>
        </div>
    );
}
