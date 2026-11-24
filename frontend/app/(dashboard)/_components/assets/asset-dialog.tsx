"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Plus, Upload } from "lucide-react";

import {
    DOCUMENT_ACCEPT,
    DOCUMENT_MAX_SIZE,
    createAsset,
    createAssetCategory,
    fetchAssetCategories,
    fetchProfile,
    fetchPhoneOperators,
    formatPhone,
    normalizePhone,
    phoneLineKind,
    updateAsset,
    uploadAssetEventReport,
    type AssetCategoryItem,
    type AssetDetail,
    type AssetListItem,
    type AssetRef,
    type PersonnelProfile,
    type PhoneOperator,
} from "@/lib/personnel";
import { fetchUsers, fullName, type Person } from "@/lib/users";

import {
    FormError,
    Modal,
    buttonClass,
    inputClass,
    primaryButtonClass,
    readableError,
    textAreaClass,
    today,
} from "./asset-ui";

/** Personel seçimindeki "kimseye verme" seçeneği */
const STOCK = "stock";
const NEW_CATEGORY = "new";
/** Operatör listesindeki "Diğer": adı elle yazılır */
const OTHER_OPERATOR = "other";

/**
 * Telefon alanına yazılanı yazarken biçimlendirir ve 11 haneyle sınırlar:
 * "05321234567" → "0532 123 45 67". Rakam dışı karakterler alınmaz; başa "0"
 * kendiliğinden gelir. "+90 532..." yapıştırılırsa ülke kodu atılır.
 */
function formatPhoneInput(raw: string): string {
    let digits = raw.replace(/\D/g, "");
    if (digits.startsWith("90") && digits.length > 10) digits = digits.slice(2);
    if (digits.startsWith("0")) digits = digits.slice(1);
    digits = digits.slice(0, 10); // 0 hariç en fazla 10 hane

    if (!digits) return raw.includes("0") ? "0" : "";
    const parts = [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)];
    return `0${parts.filter(Boolean).join(" ")}`;
}

export type AssetDialogMode =
    | {
        kind: "create";
        /** Kişi kartından açıldıysa personel sabit */
        userId?: number;
        userName?: string;
        /** Arızalı iade edilen cihazın yerine veriliyorsa */
        replaces?: AssetRef;
    }
    | { kind: "edit"; asset: AssetListItem };

type Props = {
    mode: AssetDialogMode;
    onClose: () => void;
    /** Kayıt başarılı. warning: cihaz kaydedildi ama tutanak yüklenemedi. */
    onSaved: (message: string, asset: AssetDetail, warning?: string) => void;
};

type Form = {
    userId: string;
    categoryId: string;
    brand: string;
    model: string;
    serialNumber: string;
    specifications: string;
    assignedAt: string;
    /** Telefon hattı */
    phoneNumber: string;
    /** "" | operatör id'si | OTHER_OPERATOR */
    operator: string;
    operatorOther: string;
};

function initialForm(mode: AssetDialogMode): Form {
    if (mode.kind === "create") {
        return {
            userId: mode.userId ? String(mode.userId) : "",
            categoryId: "",
            brand: "",
            model: "",
            serialNumber: "",
            specifications: "",
            assignedAt: today(),
            phoneNumber: "",
            operator: "",
            operatorOther: "",
        };
    }
    const a = mode.asset;
    return {
        userId: a.holder ? String(a.holder.id) : STOCK,
        categoryId: String(a.category.id),
        brand: a.brand,
        model: a.model,
        serialNumber: a.serialNumber ?? "",
        specifications: a.specifications ?? "",
        // Tarihi bilinmeyen (Excel'den aktarılan) zimmette boş gelir, istenirse girilir
        assignedAt: a.assignedAt ?? "",
        phoneNumber: a.phoneNumber ? formatPhone(a.phoneNumber) : "",
        operator: a.operator ? String(a.operator.id) : a.operatorOther ? OTHER_OPERATOR : "",
        operatorOther: a.operatorOther ?? "",
    };
}

/** Yeni zimmet / depoya cihaz ekleme ve cihaz bilgilerini düzenleme */
export function AssetDialog({ mode, onClose, onSaved }: Props) {
    const isCreate = mode.kind === "create";
    const editing = mode.kind === "edit" ? mode.asset : null;
    const fixedUser = mode.kind === "create" && mode.userId ? mode.userName ?? "Personel" : null;
    const replaces = mode.kind === "create" ? mode.replaces : undefined;

    const [form, setForm] = useState<Form>(() => initialForm(mode));
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [categories, setCategories] = useState<AssetCategoryItem[]>([]);
    const [newCategory, setNewCategory] = useState("");
    const [addingCategory, setAddingCategory] = useState(false);

    const [operators, setOperators] = useState<PhoneOperator[]>([]);

    /** Kişi kartından getirilen numara (alan hâlâ bu değerdeyse altında not gösterilir) */
    const [prefill, setPrefill] = useState("");
    const prefillRef = useRef("");
    const formRef = useRef(form);
    formRef.current = form;

    const [people, setPeople] = useState<Person[]>([]);
    const needsPeople = isCreate && !fixedUser;
    const [peopleLoading, setPeopleLoading] = useState(needsPeople);

    useEffect(() => {
        let cancelled = false;
        fetchAssetCategories()
            .then((rows) => !cancelled && setCategories(rows))
            .catch((e) => !cancelled && setError(readableError(e)));
        fetchPhoneOperators()
            .then((rows) => !cancelled && setOperators(rows))
            .catch((e) => !cancelled && setError(readableError(e)));
        return () => {
            cancelled = true;
        };
    }, []);

    useEffect(() => {
        if (!needsPeople) return;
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
    }, [needsPeople]);

    function setField<K extends keyof Form>(field: K, value: Form[K]) {
        setForm((prev) => ({ ...prev, [field]: value }));
    }

    const toPerson = isCreate && form.userId !== "" && form.userId !== STOCK;
    // Teslim tarihi: yeni zimmette ve zimmetteki cihaz düzenlenirken gösterilir (boş bırakılabilir)
    const showAssignedAt = toPerson || editing?.status === "ASSIGNED";

    // Cep telefonunda numara + operatör, masa telefonunda sadece dahili istenir
    const selectedCategory = categories.find((c) => String(c.id) === form.categoryId);
    const lineKind = phoneLineKind(selectedCategory?.name);
    const isPhone = lineKind === "MOBILE";
    const isDesk = lineKind === "DESK";
    const isOtherOperator = form.operator === OTHER_OPERATOR;

    /*
     * Yeni zimmette hat bir kişiye veriliyorsa kişinin kartındaki numara getirilir:
     * cep telefonu → şirket cebi, masa telefonu → dahili. Alan düzenlenebilir;
     * kullanıcı kendisi bir şey yazdıysa üzerine yazılmaz.
     */
    const prefillUserId = isCreate && form.userId && form.userId !== STOCK ? Number(form.userId) : null;
    useEffect(() => {
        if (!prefillUserId || !lineKind) return;
        let cancelled = false;
        fetchProfile(prefillUserId)
            .then((p) => {
                if (cancelled) return;
                // Backend imza için şirket cebini de gönderir (signaturePhoneSource = "company")
                const profile = p as PersonnelProfile & {
                    signaturePhone?: string | null;
                    signaturePhoneSource?: "company" | "personal" | null;
                };
                const raw =
                    lineKind === "DESK"
                        ? profile.extension
                        : profile.signaturePhoneSource === "company"
                            ? profile.signaturePhone
                            : null;
                const value = !raw
                    ? ""
                    : lineKind === "DESK"
                        ? raw.replace(/\D/g, "").slice(0, 6)
                        : formatPhoneInput(raw);

                const current = formRef.current.phoneNumber;
                if (current && current !== prefillRef.current) return; // elle yazılmış
                prefillRef.current = value;
                setPrefill(value);
                setForm((prev) => ({ ...prev, phoneNumber: value }));
            })
            .catch(() => {
                // Kişi kartı okunamazsa (yetki vb.) alan boş kalır, elle girilir
            });
        return () => {
            cancelled = true;
        };
    }, [prefillUserId, lineKind]);

    const showPrefillNote = !!prefill && form.phoneNumber === prefill;

    async function addCategory() {
        const name = newCategory.trim();
        if (!name || addingCategory) return;
        setAddingCategory(true);
        setError(null);
        try {
            const created = await createAssetCategory(name);
            setCategories((prev) =>
                [...prev, created].sort((a, b) => a.name.localeCompare(b.name, "tr")),
            );
            setField("categoryId", String(created.id));
            setNewCategory("");
        } catch (e) {
            setError(readableError(e));
        } finally {
            setAddingCategory(false);
        }
    }

    async function save() {
        if (saving) return;
        setError(null);

        if (isCreate && !form.userId) return setError("Personel seçin ya da \"Depoya al\" deyin.");
        if (!form.categoryId || form.categoryId === NEW_CATEGORY) return setError("Kategori seçilmedi.");
        if (!form.brand.trim() || !form.model.trim()) return setError("Marka ve model zorunludur.");
        if (file && file.size > DOCUMENT_MAX_SIZE) return setError("Tutanak dosyası 10 MB'tan büyük olamaz.");

        let phoneNumber: string | null = null;
        if (isPhone) {
            if (!form.phoneNumber.trim()) return setError("Telefon numarası zorunludur.");
            phoneNumber = normalizePhone(form.phoneNumber);
            if (!phoneNumber) return setError("Geçerli bir cep telefonu numarası girin (05XX XXX XX XX).");
            if (!form.operator) return setError("Operatör seçin.");
            if (isOtherOperator && !form.operatorOther.trim()) return setError("Operatör adını yazın.");
        }
        if (isDesk) {
            phoneNumber = form.phoneNumber.trim();
            if (!phoneNumber) return setError("Dahili numara zorunludur.");
            if (!/^\d{2,6}$/.test(phoneNumber)) return setError("Dahili numara 2–6 haneli olmalıdır.");
        }

        const common = {
            categoryId: Number(form.categoryId),
            brand: form.brand.trim(),
            model: form.model.trim(),
            serialNumber: form.serialNumber.trim() || null,
            specifications: form.specifications.trim() || null,
            // Telefon değilse hat bilgisi boş gönderilir (backend de siler)
            phoneNumber,
            operatorId: isPhone && !isOtherOperator ? Number(form.operator) : null,
            operatorOther: isPhone && isOtherOperator ? form.operatorOther.trim() : null,
        };

        setSaving(true);
        try {
            let saved: AssetDetail;
            if (editing) {
                saved = await updateAsset(editing.id, {
                    ...common,
                    // Tarih boş bırakıldıysa mevcut teslim tarihi korunur
                    ...(editing.status === "ASSIGNED" && form.assignedAt && form.assignedAt !== editing.assignedAt
                        ? { assignedAt: form.assignedAt }
                        : {}),
                });
                onSaved("Cihaz bilgileri güncellendi.", saved);
                return;
            }

            saved = await createAsset({
                ...common,
                userId: toPerson ? Number(form.userId) : null,
                // Boşsa backend bugünün tarihini yazar
                assignedAt: toPerson ? form.assignedAt || null : null,
                replacesAssetId: toPerson ? replaces?.id ?? null : null,
            });
            const message = toPerson ? "Zimmet kaydı oluşturuldu." : "Cihaz depoya eklendi.";

            const eventId = saved.currentAssignment?.eventId;
            if (file && eventId) {
                try {
                    saved = await uploadAssetEventReport(saved.id, eventId, file);
                } catch (e) {
                    onSaved(message, saved, `Tutanak yüklenemedi: ${readableError(e)}`);
                    return;
                }
            }
            onSaved(message, saved);
        } catch (e) {
            setError(readableError(e));
        } finally {
            setSaving(false);
        }
    }

    const title = editing ? "Cihaz Bilgilerini Düzenle" : "Yeni Zimmet";
    const subtitle = editing
        ? `${editing.brand} ${editing.model}`
        : replaces
            ? `${replaces.label} cihazının yerine verilecek cihaz`
            : fixedUser
                ? `${fixedUser} adlı personele cihaz teslim edin.`
                : "Bir cihazı personele teslim edin ya da depoya ekleyin.";

    return (
        <Modal
            title={title}
            subtitle={subtitle}
            busy={saving}
            onClose={onClose}
            onSubmit={() => void save()}
            footer={
                <>
                    <button type="button" className={buttonClass} disabled={saving} onClick={onClose}>
                        Vazgeç
                    </button>
                    <button type="submit" className={primaryButtonClass} disabled={saving}>
                        {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
                        {editing ? "Değişiklikleri Kaydet" : form.userId === STOCK ? "Depoya Ekle" : "Zimmeti Kaydet"}
                    </button>
                </>
            }
        >
            {isCreate && !fixedUser && (
                <label className="block space-y-1 text-xs font-medium">
                    Personel *
                    <select
                        autoFocus
                        className={inputClass}
                        value={form.userId}
                        disabled={peopleLoading}
                        onChange={(e) => setField("userId", e.target.value)}
                    >
                        <option value="">{peopleLoading ? "Personel listesi yükleniyor..." : "Personel seçin…"}</option>
                        <option value={STOCK}>— Kimseye verme, depoya al</option>
                        {people.map((p) => (
                            <option key={p.id} value={p.id}>
                                {fullName(p)}
                            </option>
                        ))}
                    </select>
                </label>
            )}

            <div className="space-y-2">
                <label className="block space-y-1 text-xs font-medium">
                    Kategori *
                    <select
                        className={inputClass}
                        value={form.categoryId}
                        onChange={(e) => {
                            const next = e.target.value;
                            // Hat türü değişirse (cep ↔ masa) yazılan numara uymaz: temizlenir
                            const nextKind = phoneLineKind(categories.find((c) => String(c.id) === next)?.name);
                            if (nextKind !== lineKind) setField("phoneNumber", "");
                            setField("categoryId", next);
                        }}
                    >
                        <option value="">Kategori seçin…</option>
                        {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                        <option value={NEW_CATEGORY}>+ Yeni kategori ekle…</option>
                    </select>
                </label>
                {form.categoryId === NEW_CATEGORY && (
                    <div className="flex items-center gap-2 rounded-md bg-secondary/50 p-2">
                        <label className="sr-only" htmlFor="new-asset-category">Yeni kategori adı</label>
                        <input
                            id="new-asset-category"
                            autoFocus
                            className={inputClass}
                            maxLength={100}
                            value={newCategory}
                            placeholder="ör. Yazıcı, Kulaklık"
                            onChange={(e) => setNewCategory(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    void addCategory();
                                }
                            }}
                        />
                        <button
                            type="button"
                            className={primaryButtonClass}
                            disabled={!newCategory.trim() || addingCategory}
                            onClick={() => void addCategory()}
                        >
                            {addingCategory ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />}
                            Ekle
                        </button>
                    </div>
                )}
            </div>

            {isDesk && (
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-medium">
                        Dahili *
                        <input
                            inputMode="numeric"
                            autoComplete="off"
                            className={inputClass}
                            maxLength={6}
                            value={form.phoneNumber}
                            onChange={(e) => setField("phoneNumber", e.target.value.replace(/\D/g, "").slice(0, 6))}
                            placeholder="ör. 1234"
                        />
                        {showPrefillNote && (
                            <span className="block font-normal text-muted-foreground">
                                Kişi kartındaki dahili getirildi, değiştirebilirsiniz.
                            </span>
                        )}
                    </label>
                </div>
            )}

            {isPhone && (
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="space-y-1 text-xs font-medium">
                        Telefon numarası *
                        <input
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            className={inputClass}
                            maxLength={14}
                            value={form.phoneNumber}
                            onChange={(e) => setField("phoneNumber", formatPhoneInput(e.target.value))}
                            placeholder="0532 123 45 67"
                        />
                        {showPrefillNote && (
                            <span className="block font-normal text-muted-foreground">
                                Kişi kartındaki şirket cebi getirildi, değiştirebilirsiniz.
                            </span>
                        )}
                    </label>
                    <label className="space-y-1 text-xs font-medium">
                        Operatör *
                        <select
                            className={inputClass}
                            value={form.operator}
                            onChange={(e) => setField("operator", e.target.value)}
                        >
                            <option value="">Operatör seçin…</option>
                            {operators.map((o) => (
                                <option key={o.id} value={o.id}>
                                    {o.name}
                                </option>
                            ))}
                            <option value={OTHER_OPERATOR}>Diğer…</option>
                        </select>
                    </label>
                    {isOtherOperator && (
                        <label className="space-y-1 text-xs font-medium sm:col-span-2">
                            Operatör adı *
                            <input
                                autoFocus
                                className={inputClass}
                                maxLength={50}
                                value={form.operatorOther}
                                onChange={(e) => setField("operatorOther", e.target.value)}
                                placeholder="ör. Pttcell"
                            />
                        </label>
                    )}
                </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1 text-xs font-medium">
                    Marka *
                    <input className={inputClass} maxLength={100} value={form.brand} onChange={(e) => setField("brand", e.target.value)} placeholder="ör. Lenovo, Samsung" />
                </label>
                <label className="space-y-1 text-xs font-medium">
                    Model *
                    <input className={inputClass} maxLength={150} value={form.model} onChange={(e) => setField("model", e.target.value)} placeholder="ör. ThinkPad E14" />
                </label>
                <label className="space-y-1 text-xs font-medium">
                    Seri numarası
                    <input className={inputClass} maxLength={100} value={form.serialNumber} onChange={(e) => setField("serialNumber", e.target.value)} placeholder="ör. PF3K2A9X" />
                </label>
                {showAssignedAt && (
                    <label className="space-y-1 text-xs font-medium">
                        Teslim tarihi
                        <input type="date" className={inputClass} max={today()} value={form.assignedAt} onChange={(e) => setField("assignedAt", e.target.value)} />
                        {isCreate && !form.assignedAt && (
                            <span className="block font-normal text-muted-foreground">Boş bırakılırsa bugünün tarihi yazılır.</span>
                        )}
                    </label>
                )}
            </div>

            <label className="block space-y-1 text-xs font-medium">
                Özellikler / aksesuarlar
                <textarea className={textAreaClass} maxLength={2000} value={form.specifications} onChange={(e) => setField("specifications", e.target.value)} placeholder="İşlemci, RAM, renk, şarj aleti, çanta vb." />
            </label>

            {isCreate && toPerson && (
                <div className="space-y-1 text-xs font-medium">
                    Zimmet tutanağı
                    <label className="flex cursor-pointer flex-col items-center gap-1 rounded-md border border-dashed border-border bg-secondary/30 px-4 py-5 text-center hover:bg-secondary/60">
                        <Upload className="size-5 text-muted-foreground" aria-hidden />
                        <span className="text-sm font-medium">{file ? file.name : "Dosya seçin"}</span>
                        <span className="font-normal text-muted-foreground">
                            PDF, Word veya görsel · en fazla 10 MB · sonradan da yüklenebilir
                        </span>
                        <input type="file" className="sr-only" accept={DOCUMENT_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                    </label>
                </div>
            )}

            <FormError message={error} />
        </Modal>
    );
}